import { resolveApiOrigin } from './api-origin.mjs';

const apiOrigin = resolveApiOrigin(process.env.API_ORIGIN, process.env.NEXT_PUBLIC_API_URL);
const API_BASE_URL = typeof window === 'undefined' ? `${apiOrigin}/api/v1` : '/api/v1';
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const UPLOAD_REQUEST_TIMEOUT_MS = 120_000;

function readStoredUser() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('eos_user');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

// Reads the non-httpOnly csrf_token cookie the API sets on login/refresh. It's
// deliberately readable by JS — the double-submit check just confirms this
// request came from same-origin code, since a cross-site page can't read it.
function readCsrfCookie() {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|; )csrf_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

class ApiClient {
  static getHeaders(extraHeaders = {}, { mutating = false } = {}) {
    const headers = { ...extraHeaders };
    if (typeof window !== 'undefined') {
      if (!Object.hasOwn(headers, 'x-tenant-id')) {
        const tenantId = localStorage.getItem('eos_tenant_id');
        if (tenantId) headers['x-tenant-id'] = tenantId;
      }
      if (mutating) {
        const csrfToken = readCsrfCookie();
        if (csrfToken) {
          headers['x-csrf-token'] = csrfToken;
        }
      }
    }
    return headers;
  }

  // Attempts a single silent access-token refresh via the httpOnly refresh_token
  // cookie. Access tokens are short-lived (15 min, see docs/auth_and_authorization.md),
  // so without this every internal request would start failing mid-session.
  static _refreshInFlight = null;

  static _tryRefreshAccessToken() {
    if (!this._refreshInFlight) {
      this._refreshInFlight = this._authorizedFetch(`${API_BASE_URL}/public/auth/refresh`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({})
      }).then((response) => response.ok, () => false).finally(() => {
        this._refreshInFlight = null;
      });
    }
    return this._refreshInFlight;
  }

  static async _fetchWithTimeout(url, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, signal: externalSignal, ...options } = {}) {
    if (externalSignal?.aborted) {
      throw externalSignal.reason instanceof Error ? externalSignal.reason : new Error('Request aborted');
    }

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort(externalSignal.reason);
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = timeoutMs > 0
      ? setTimeout(() => {
        timedOut = true;
        controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
      }, timeoutMs)
      : null;

    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (timedOut) {
        throw new Error(`Request timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  // Shared fetch wrapper for authenticated internal routes: sends cookies, attaches
  // the CSRF header on mutations, and retries once after a silent refresh on a 401.
  static async _authorizedFetch(url, { tenantId, retryOnUnauthorized = true, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, ...options } = {}) {
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase());
    const extraHeaders = {
      ...(typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
      ...(tenantId ? { 'x-tenant-id': tenantId } : {})
    };
    const build = () => ({
      ...options,
      timeoutMs,
      credentials: 'include',
      headers: this.getHeaders(extraHeaders, { mutating })
    });

    let res = await this._fetchWithTimeout(url, build());

    if (retryOnUnauthorized && res.status === 401) {
      const refreshed = await this._tryRefreshAccessToken();
      if (refreshed) {
        res = await this._fetchWithTimeout(url, build());
      }
    }

    return res;
  }

  static async checkSlug(slug) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/auth/check-slug?slug=${encodeURIComponent(slug)}`);
      const data = await res.json();
      return data;
    } catch (err) {
      return { success: false, available: false, error: err.message };
    }
  }

  static async getPublicTenantBySlug(slug) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/tenants/${encodeURIComponent(slug)}`);
      const data = await res.json();
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async registerUser(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/register`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.status >= 400 && res.status < 500) {
        return { success: false, error: data.error || 'Registration failed' };
      }
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async loginUser(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/login`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.status >= 400 && res.status < 500) {
        return { success: false, error: data.error || 'Login failed' };
      }
      if (!res.ok) throw new Error(data.error || 'Login failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // Session bootstrap for page load: the access_token cookie is httpOnly, so this
  // is the only way the client can tell whether it's actually logged in.
  static async getMe() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/me`);
      if (!res.ok) return { success: false };
      return await res.json();
    } catch (err) {
      return { success: false };
    }
  }

  static async logout() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/logout`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({})
      });
      return await res.json();
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async createTenant(payload) {
    try {
      // ownerUserId is intentionally omitted — the API derives the owner from the
      // authenticated session (see apps/api/src/routes/v1/internal/index.js) so a
      // tenant can never be provisioned "owned by" someone else's account.
      const body = {
        name: payload.name || payload.tenantName,
        slug: payload.slug,
        orgName: payload.orgName || payload.organizationName || 'Main Campus',
        orgCode: payload.orgCode || 'BRANCH-01'
      };
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/tenants`, {
        method: 'POST',
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tenant creation failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getPublicCourses(params = {}) {
    try {
      const searchParams = new URLSearchParams();
      if (params.search) searchParams.set('search', params.search);
      if (params.tenantId) searchParams.set('tenantId', params.tenantId);
      if (params.tenantSlug) searchParams.set('tenantSlug', params.tenantSlug);
      if (params.level && params.level !== 'ALL' && params.level !== 'ALL_LEVELS') searchParams.set('level', params.level);
      if (params.limit) searchParams.set('limit', params.limit);
      if (params.offset) searchParams.set('offset', params.offset);

      const qs = searchParams.toString();
      const url = `${API_BASE_URL}/public/courses${qs ? `?${qs}` : ''}`;
      const res = await this._fetchWithTimeout(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch public courses');
      return data;
    } catch (err) {
      return { success: false, data: [], institutions: [], error: err.message };
    }
  }

  static async getPublicCourseById(courseId) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/courses/${courseId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch public course');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getCourses({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch courses');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getCourseById(courseId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses/${courseId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch course details');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async createCourse(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Course creation failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getCourseModules(courseId, { tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses/${courseId}/modules`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch modules');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async createCourseModule(courseId, payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses/${courseId}/modules`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Module creation failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async updateCourseModule(courseId, moduleId, payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses/${courseId}/modules/${moduleId}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Module update failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async reorderCourseModules(courseId, moduleIds) {
    try {
      const response = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses/${courseId}/modules/order`, {
        method: 'PATCH',
        body: JSON.stringify({ moduleIds })
      });
      return await response.json();
    } catch {
      return { success: false, error: 'Could not save the lesson order.' };
    }
  }

  static async deleteCourseModule(courseId, moduleId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/courses/${courseId}/modules/${moduleId}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Module deletion failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static _uploadFileToPresignedUrl(uploadUrl, file, headers = {}, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl);
      for (const [key, value] of Object.entries(headers || {})) {
        if (key.toLowerCase() !== 'content-length' && key.toLowerCase() !== 'host') {
          xhr.setRequestHeader(key, value);
        }
      }
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && typeof onProgress === 'function') {
          onProgress({
            percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
            loaded: event.loaded,
            total: event.total
          });
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Direct storage upload failed (${xhr.status})`));
        }
      };
      xhr.onerror = () => {
        reject(new Error('Direct storage upload failed. Verify Cloudflare R2 CORS allows PUT requests from this origin.'));
      };
      xhr.timeout = 15 * 60 * 1000;
      xhr.ontimeout = () => {
        reject(new Error('Direct storage upload timed out.'));
      };
      xhr.send(file);
    });
  }

  static async uploadMediaPresigned({ file, mimeType, onProgress }) {
    try {
      const presignRes = await this._authorizedFetch(`${API_BASE_URL}/internal/media/presign`, {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType,
          sizeBytes: file.size
        })
      });
      const presignData = await presignRes.json().catch(() => ({}));
      if (!presignRes.ok || !presignData.success) {
        throw new Error(presignData.error || `Could not prepare upload (${presignRes.status})`);
      }

      const { id, uploadUrl, headers } = presignData.data;
      await this._uploadFileToPresignedUrl(uploadUrl, file, headers, onProgress);

      const confirmUpload = async () => {
        const confirmRes = await this._authorizedFetch(`${API_BASE_URL}/internal/media/confirm`, {
          method: 'POST',
          body: JSON.stringify({ mediaAssetId: id })
        });
        const text = await confirmRes.text().catch(() => '');
        let confirmData = {};
        try {
          confirmData = text ? JSON.parse(text) : {};
        } catch {
          confirmData = {};
        }
        return {
          confirmRes,
          confirmData,
          rawText: text,
          isJson: Boolean(confirmData && typeof confirmData === 'object' && ('success' in confirmData || 'error' in confirmData))
        };
      };

      const retryDelays = [1000, 2000, 3000];
      let attemptResult = await confirmUpload();
      for (let i = 0; i < retryDelays.length && !attemptResult.confirmRes.ok && !attemptResult.isJson && attemptResult.confirmRes.status >= 500; i++) {
        await new Promise((r) => setTimeout(r, retryDelays[i]));
        attemptResult = await confirmUpload();
      }
      const { confirmRes, confirmData } = attemptResult;
      if (!confirmRes.ok || !confirmData.success) {
        throw new Error(confirmData.error || `Could not confirm upload (${confirmRes.status})`);
      }
      return confirmData;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async uploadMediaFile({ filename, fileData, mimeType }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/media/upload`, {
        method: 'POST',
        timeoutMs: UPLOAD_REQUEST_TIMEOUT_MS,
        body: JSON.stringify({ filename, fileData, mimeType })
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(res.ok ? 'Invalid server response' : `Media upload failed (${res.status})`);
      }
      if (!res.ok) throw new Error(data.error || `Media upload failed (${res.status})`);
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getMediaStatus(mediaId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/media/status/${mediaId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch media status');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async _learningRequest(path, { label, fallbackError, ...options } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning${path}`, options);
      const data = await res.json();
      // Instructors/admins previewing a course are not enrolled as students;
      // 403 on student learning endpoints is expected and handled by callers.
      if (res.status === 403) {
        return { success: false, error: data.error || fallbackError };
      }
      if (!res.ok) throw new Error(data.error || fallbackError);
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async completeLesson({ studentUserId, lessonModuleId, batchId }) {
    const activeUser = readStoredUser();
    const resolvedUserId = studentUserId || activeUser.id || activeUser.userId;
    if (!resolvedUserId) return { success: false, error: 'User not authenticated' };
    return this._learningRequest('/lessons/complete', {
      label: 'completeLesson',
      fallbackError: 'Failed to complete lesson',
      method: 'POST',
      body: JSON.stringify({ studentUserId: resolvedUserId, lessonModuleId, batchId })
    });
  }

  static async getCourseProgress(courseId, studentUserId, { tenantId } = {}) {
    try {
      const activeUser = readStoredUser();
      const resolvedUserId = studentUserId || activeUser.id || activeUser.userId;
      if (!resolvedUserId) {
        return { success: false, error: 'User not authenticated', data: { completedLessonIds: [], progressPercent: 0 } };
      }
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/courses/${courseId}/progress?studentUserId=${resolvedUserId}`, { tenantId });
      if (res.status === 403) {
        return { success: false, error: 'Forbidden', data: { completedLessonIds: [], progressPercent: 0 } };
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch course progress');
      return data;
    } catch (err) {
      return { success: false, error: err.message, data: { completedLessonIds: [], progressPercent: 0 } };
    }
  }

  static async startQuiz(lessonModuleId) {
    return this.quizAttemptRequest('start', { lessonModuleId });
  }

  static async submitQuiz({ lessonModuleId, attemptId, answers }) {
    return this.quizAttemptRequest('submit', { lessonModuleId, attemptId, answers });
  }

  static async quizAttemptRequest(action, payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/quizzes/${action}`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return await res.json();
    } catch {
      return { success: false, error: 'Could not reach the quiz server. Try again.' };
    }
  }

  static getAssignmentSubmission(moduleId) {
    return this._assignmentRequest(`/${encodeURIComponent(moduleId)}/submission`);
  }

  static uploadAssignment(moduleId, file) {
    return this._assignmentRequest(`/${encodeURIComponent(moduleId)}/submission?filename=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: file
    });
  }

  static getAssignmentSubmissions(courseId, moduleId) {
    const query = moduleId ? `?moduleId=${encodeURIComponent(moduleId)}` : '';
    return this._assignmentRequest(`/courses/${encodeURIComponent(courseId)}/submissions${query}`);
  }

  static gradeAssignment(submissionId, grade) {
    return this._assignmentRequest(`/submissions/${encodeURIComponent(submissionId)}/grade`, {
      method: 'PATCH',
      body: JSON.stringify(grade)
    });
  }

  static async _assignmentRequest(path, options) {
    try {
      const response = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/assignments${path}`, options);
      return await response.json();
    } catch {
      return { success: false, error: 'Could not reach the assignment service. Try again.' };
    }
  }

  static async getQuizAssessment(moduleId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/quizzes/${moduleId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load quiz assessment');
      return data;
    } catch (err) {
      console.error('API getQuizAssessment Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async submitQuizAttempt(moduleId, { answers, batchId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/quizzes/${moduleId}/attempts`, {
        method: 'POST',
        body: JSON.stringify({ answers: answers || {}, batchId: batchId || null })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit quiz attempt');
      return data;
    } catch (err) {
      console.error('API submitQuizAttempt Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getCourseGradebook(courseId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/courses/${courseId}/gradebook`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch course gradebook');
      return data;
    } catch (err) {
      console.error('API getCourseGradebook Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async overrideScoreResult(scoreResultId, { marksEarned, feedback }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/score-results/${scoreResultId}/override`, {
        method: 'POST',
        body: JSON.stringify({ marksEarned, feedback })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to override score');
      return data;
    } catch (err) {
      console.error('API overrideScoreResult Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async recordManualScore(gradeItemId, { studentUserId, marksEarned, feedback }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/grade-items/${gradeItemId}/manual-score`, {
        method: 'POST',
        body: JSON.stringify({ studentUserId, marksEarned, feedback })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record manual score');
      return data;
    } catch (err) {
      console.error('API recordManualScore Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async updateScoreResultStatus(scoreResultId, { status, feedback }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/score-results/${scoreResultId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, feedback })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update score status');
      return data;
    } catch (err) {
      console.error('API updateScoreResultStatus Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getCourseMyScores(courseId, studentUserId = null) {
    try {
      const qs = studentUserId ? `?studentUserId=${encodeURIComponent(studentUserId)}` : '';
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/courses/${courseId}/my-scores${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch course scores');
      return data;
    } catch (err) {
      console.error('API getCourseMyScores Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getMyScoreSummary() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/scores/my-summary`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch score summary');
      return data;
    } catch (err) {
      console.error('API getMyScoreSummary Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getTenantScoreSummary() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/scores/tenant-summary`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch tenant score summary');
      return data;
    } catch (err) {
      console.error('API getTenantScoreSummary Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static getLessonNotes(lessonId, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/notes`, {
      label: 'getLessonNotes',
      fallbackError: 'Failed to fetch lesson notes',
      tenantId
    });
  }

  static saveLessonNotes(lessonId, content, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/notes`, {
      label: 'saveLessonNotes',
      fallbackError: 'Failed to save lesson notes',
      method: 'PUT',
      tenantId,
      body: JSON.stringify({ content })
    });
  }

  static async getCourseGradebook(courseId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/courses/${courseId}/gradebook`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch course gradebook');
      return data;
    } catch (err) {
      console.error('API getCourseGradebook Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async overrideScoreResult(scoreResultId, { marksEarned, feedback }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/score-results/${scoreResultId}/override`, {
        method: 'POST',
        body: JSON.stringify({ marksEarned, feedback })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to override score');
      return data;
    } catch (err) {
      console.error('API overrideScoreResult Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async recordManualScore(gradeItemId, { studentUserId, marksEarned, feedback }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/grade-items/${gradeItemId}/manual-score`, {
        method: 'POST',
        body: JSON.stringify({ studentUserId, marksEarned, feedback })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record manual score');
      return data;
    } catch (err) {
      console.error('API recordManualScore Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async updateScoreResultStatus(scoreResultId, { status, feedback }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/score-results/${scoreResultId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, feedback })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update score status');
      return data;
    } catch (err) {
      console.error('API updateScoreResultStatus Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getCourseMyScores(courseId, studentUserId = null) {
    try {
      const qs = studentUserId ? `?studentUserId=${encodeURIComponent(studentUserId)}` : '';
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/courses/${courseId}/my-scores${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch course scores');
      return data;
    } catch (err) {
      console.error('API getCourseMyScores Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getMyScoreSummary() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/scores/my-summary`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch score summary');
      return data;
    } catch (err) {
      console.error('API getMyScoreSummary Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static async getTenantScoreSummary() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/learning/scores/tenant-summary`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch tenant score summary');
      return data;
    } catch (err) {
      console.error('API getTenantScoreSummary Error:', err.message);
      return { success: false, error: err.message };
    }
  }

  static getLessonNotes(lessonId, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/notes`, {
      label: 'getLessonNotes',
      fallbackError: 'Failed to fetch lesson notes',
      tenantId
    });
  }

  static saveLessonNotes(lessonId, content, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/notes`, {
      label: 'saveLessonNotes',
      fallbackError: 'Failed to save lesson notes',
      method: 'PUT',
      tenantId,
      body: JSON.stringify({ content })
    });
  }

  static async getUserProfile() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/users/profile`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch user profile');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async updateUserProfile(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/users/profile`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update profile');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async changePassword(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/users/change-password`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to change password');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getTenantSettings({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/tenants/current`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch tenant settings');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async updateTenantSettings(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/tenants/current/settings`, {
        method: 'PATCH',
        headers: payload.tenantId ? { 'x-tenant-id': payload.tenantId } : undefined,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update tenant settings');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static getLessonBookmarks(lessonId, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/bookmarks`, {
      label: 'getLessonBookmarks',
      fallbackError: 'Failed to fetch bookmarks',
      tenantId
    });
  }

  static createLessonBookmark(lessonId, payload, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/bookmarks`, {
      label: 'createLessonBookmark',
      fallbackError: 'Failed to create bookmark',
      method: 'POST',
      tenantId,
      body: JSON.stringify(payload)
    });
  }

  static deleteLessonBookmark(lessonId, bookmarkId, { tenantId } = {}) {
    return this._learningRequest(`/lessons/${lessonId}/bookmarks/${bookmarkId}`, {
      label: 'deleteLessonBookmark',
      fallbackError: 'Failed to delete bookmark',
      method: 'DELETE',
      tenantId
    });
  }

  static async getEnrollments(filters = {}) {
    try {
      const queryParams = new URLSearchParams();
      if (filters.courseId) queryParams.append('courseId', filters.courseId);
      if (filters.batchId) queryParams.append('batchId', filters.batchId);
      if (filters.status) queryParams.append('status', filters.status);
      if (filters.search) queryParams.append('search', filters.search);
      if (filters.studentUserId) queryParams.append('studentUserId', filters.studentUserId);
      const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';

      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/enrollments${qs}`, { tenantId: filters.tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch enrollments');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async requestCourseEnrollment(courseId, payload) {
    return this.courseEnrollmentRequest(courseId, 'enroll', payload);
  }

  static async selfEnrollCourse(courseId) {
    return this.courseEnrollmentRequest(courseId, 'self-enroll');
  }

  static async courseEnrollmentRequest(courseId, action, payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/courses/${encodeURIComponent(courseId)}/${action}`, {
        method: 'POST',
        body: JSON.stringify(payload || {})
      });
      return await res.json();
    } catch {
      return { success: false, error: 'Could not complete course enrollment.' };
    }
  }

  static async saveCourseSettings(courseId, settings, { publish = false } = {}) {
    try {
      const url = `${API_BASE_URL}/internal/academics/courses/${encodeURIComponent(courseId)}`;
      const response = await this._authorizedFetch(publish ? `${url}/publish` : url, {
        method: publish ? 'POST' : 'PATCH',
        body: JSON.stringify(publish ? {} : settings)
      });
      return await response.json();
    } catch {
      return { success: false, error: 'Could not update the course.' };
    }
  }

  static async enrollStudent(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/enrollments`, {
        method: 'POST',
        headers: payload.tenantId ? { 'x-tenant-id': payload.tenantId } : undefined,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data.error && data.error !== 'Bad Request' ? data.error : data.message || data.error) || 'Failed to enroll student');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async updateEnrollment(id, payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/enrollments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data.error && data.error !== 'Bad Request' ? data.error : data.message || data.error) || 'Failed to update enrollment');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async deleteEnrollment(id) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/enrollments/${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete enrollment');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async liveClasses(courseId, { tenantId, path = '', payload, ...options } = {}) {
    try {
      const res = await this._authorizedFetch(
        `${API_BASE_URL}/internal/academics/courses/${encodeURIComponent(courseId)}/live-classes${path}`,
        { tenantId, cache: 'no-store', ...options, body: payload && JSON.stringify(payload) }
      );
      const data = await res.json();
      if (res.ok) return data;
      return { success: false, error: data.error || 'Could not complete the live class request.' };
    } catch {
      return { success: false, error: 'Could not connect to live classes.' };
    }
  }

  static async getBatches(courseId, { tenantId } = {}) {
    try {
      const qs = courseId ? `?courseId=${courseId}` : '';
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/batches${qs}`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch batches');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async createBatch(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/batches`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create batch');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async verifyActivationToken(token) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/auth/verify-activation-token?token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid or expired activation link');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async activateAccount({ token, password }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/activate`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({ token, password })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Account activation failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async forgotPassword(email) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/forgot-password`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send reset link');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async verifyResetToken(token) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/verify-reset-token`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({ token })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid or expired reset token');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async resetPassword({ token, password }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/auth/reset-password`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({ token, password })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset password');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ==========================================
  // Announcements API
  // ==========================================
  static async getAnnouncements(params = {}) {
    try {
      const query = new URLSearchParams();
      if (params.scope) query.append('scope', params.scope);
      if (params.courseId) query.append('courseId', params.courseId);
      if (params.batchId) query.append('batchId', params.batchId);
      if (params.status) query.append('status', params.status);
      if (params.limit) query.append('limit', String(params.limit));
      if (params.cursor) query.append('cursor', params.cursor);

      const qs = query.toString();
      const url = `${API_BASE_URL}/internal/announcements${qs ? `?${qs}` : ''}`;
      const res = await this._authorizedFetch(url, { method: 'GET' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to fetch announcements' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async createAnnouncement(payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/announcements`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to create announcement' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async updateAnnouncement(id, payload) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/announcements/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to update announcement' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async publishAnnouncement(id) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/announcements/${encodeURIComponent(id)}/publish`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to publish announcement' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async deleteAnnouncement(id) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/announcements/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to delete announcement' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  // ==========================================
  // Notifications API
  // ==========================================
  static async getNotifications(params = {}) {
    try {
      const query = new URLSearchParams();
      if (params.unreadOnly) query.append('unreadOnly', 'true');
      if (params.limit) query.append('limit', String(params.limit));
      if (params.cursor) query.append('cursor', params.cursor);

      const qs = query.toString();
      const url = `${API_BASE_URL}/internal/notifications${qs ? `?${qs}` : ''}`;
      const res = await this._authorizedFetch(url, { method: 'GET' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to fetch notifications' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async getUnreadNotificationCount() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/notifications/unread-count`, {
        method: 'GET'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to fetch unread count' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async markNotificationRead(id) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to mark notification as read' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  static async markAllNotificationsRead() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/notifications/read-all`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, status: res.status, error: data.error || 'Failed to mark all notifications as read' };
      }
      return data;
    } catch (err) {
      return { success: false, status: 0, error: err.message };
    }
  }

  // Storefront Public APIs
  static async getStorefront(slug) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/storefront/${encodeURIComponent(slug)}`, {
        cache: 'no-store'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Institution storefront not found');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getStorefrontCourses(slug) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/storefront/${encodeURIComponent(slug)}/courses`, {
        cache: 'no-store'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch courses');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getStorefrontCourse(slug, courseId) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/public/storefront/${encodeURIComponent(slug)}/courses/${encodeURIComponent(courseId)}`, {
        cache: 'no-store'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Course not found');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async enrollStorefront(slug, { courseId, email, name }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/public/storefront/${encodeURIComponent(slug)}/enroll`, {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify({ courseId, email, name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to enroll');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getTeamMembers({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/team`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load team members');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async inviteTeamMember({ tenantId, name, email, role = 'INSTRUCTOR' }) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/team`, {
        method: 'POST',
        tenantId,
        body: JSON.stringify({ name, email, role })
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data.error && data.error !== 'Bad Request' ? data.error : data.message || data.error) || 'Failed to add team member');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async removeTeamMember(userId, { tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/team/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        tenantId
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to remove team member');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getInstituteAnalytics({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/analytics`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load analytics');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getAllLiveClasses({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/academics/live-classes`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load live schedule');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getMediaLibrary({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/media`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load media library');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async retryMediaTranscode(mediaId, { tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/media/${encodeURIComponent(mediaId)}/retry`, {
        method: 'POST',
        tenantId,
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to retry transcode');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async deleteMediaAsset(mediaId, { tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/media/${encodeURIComponent(mediaId)}`, {
        method: 'DELETE',
        tenantId
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete media asset');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async updateMemberStatus(userId, status, { tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/team/${encodeURIComponent(userId)}/status`, {
        method: 'PATCH',
        tenantId,
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getTenantActivity({ tenantId } = {}) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/internal/tenants/current/activity`, { tenantId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load activity');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getPlatformOverview() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/overview`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load platform overview');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getPlatformTenants() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/tenants`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load tenants');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async updatePlatformTenantStatus(tenantId, status) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/tenants/${encodeURIComponent(tenantId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update tenant status');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getPlatformUsers(query = '') {
    try {
      const qs = query ? `?q=${encodeURIComponent(query)}` : '';
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/users${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load users');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async revokeUserSessions(userId) {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/users/${encodeURIComponent(userId)}/revoke-sessions`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to revoke sessions');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async getPlatformJobs() {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/jobs`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load jobs');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async retryPlatformJob(id, kind = 'outbox') {
    try {
      const res = await this._authorizedFetch(`${API_BASE_URL}/admin/jobs/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
        body: JSON.stringify({ kind })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to retry job');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  static async adminLogin(email, password) {
    try {
      const res = await this._fetchWithTimeout(`${API_BASE_URL}/admin/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Operator sign-in failed');
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  }
}

export { ApiClient };


