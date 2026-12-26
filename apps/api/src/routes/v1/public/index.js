const { createHash, randomBytes } = require('node:crypto');
const { tenantSettingsSchema } = require('../tenantSettings');
const { authenticateJWT } = require('../../../middleware/auth');
const { getUserId, isUuid } = require('../../../middleware/tenantScope');
const { isPublishedPublicCourse, requireFreePublicCourse } = require('../courseAvailability');
const { mediaUrlsForCourse } = require('../../mediaAccess');
const { academicsDomain, identityDomain, learningDomain, infraMail } = require('../../../bootstrap/domain-bridge');
const { getPasswordResetBaseUrl } = infraMail;
const { Course } = academicsDomain.domain;
const { TenantSlug } = identityDomain.domain;
const { queueEnrollmentInvitation } = require('../enrollmentInvitation');
const { STUDENT_ACTIVATION_TYPE, activationPasswordHash } = learningDomain.application;
const { setAuthCookies, clearAuthCookies, generateCsrfToken } = require('../../../middleware/authCookies');

const passwordResetRequestAcknowledgment = {
  success: true,
  message: 'If an account exists with that email, you will receive a password reset link.'
};

function hashResetToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function verifyStudentActivation(tokenService, token) {
  const decoded = tokenService.verifyToken(token);
  if (decoded?.type === STUDENT_ACTIVATION_TYPE && typeof decoded.nonce === 'string' &&
      /^[0-9a-f]{64}$/.test(decoded.nonce)) {
    return decoded;
  }
  return null;
}

class RegistrationRejected extends Error {}

async function publicRoutes(fastify, options) {
  const container = options.container;

  fastify.get('/ping', async (request, reply) => {
    return { status: 'pong' };
  });

  // User Login Route (Bcrypt Hash Check & Real JWT Generation)
  fastify.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string' },
            password: { type: 'string', minLength: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      const useCase = container.resolve('LoginUserUseCase');
      const result = await useCase.execute({
        ...request.body,
        userAgent: request.headers['user-agent'],
        ipAddress: request.ip
      });

      if (result.isFailure) {
        return reply.status(401).send({
          success: false,
          error: result.error
        });
      }

      const data = result.getValue();

      // Platform operators have their own dedicated /admin/login and cannot enter student/institute portals.
      try {
        const db = container.resolve('DatabaseClient');
        if (db?.query) {
          const { rows } = await db.query('SELECT is_platform_admin FROM users WHERE id = $1 LIMIT 1', [data.user.id]);
          if (rows[0]?.is_platform_admin === true) {
            return reply.status(403).send({
              success: false,
              error: 'Platform operators must sign in at /admin/login.'
            });
          }
        }
      } catch {
        // Ignore when DatabaseClient is not registered in isolated unit tests.
      }

      // Web clients: httpOnly cookies (see docs/auth_and_authorization.md). Mobile/API
      // clients that ignore Set-Cookie still get the tokens in the body below.
      const csrfToken = generateCsrfToken();
      setAuthCookies(reply, { accessToken: data.accessToken, refreshToken: data.refreshToken, csrfToken });

      return reply.status(200).send({
        success: true,
        token: data.token,
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        csrfToken,
        tenants: data.tenants,
        // `data` kept for backward compatibility; `user` is the field the web client actually reads.
        data: data.user,
        user: data.user
      });
    }
  );

  // Refresh Access Token Route (Opaque Refresh Token Rotation)
  fastify.post(
    '/auth/refresh',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        body: {
          type: 'object',
          properties: {
            refreshToken: { type: 'string', minLength: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      // Cookie-based web clients never put it in the body; mobile/API clients do.
      const refreshToken = request.cookies.refresh_token || (request.body && request.body.refreshToken);

      const useCase = container.resolve('RefreshTokenUseCase');
      const result = await useCase.execute({
        refreshToken,
        userAgent: request.headers['user-agent'],
        ipAddress: request.ip
      });

      if (result.isFailure) {
        return reply.status(401).send({ success: false, error: result.error });
      }

      const data = result.getValue();
      const csrfToken = generateCsrfToken();
      setAuthCookies(reply, { accessToken: data.accessToken, refreshToken: data.refreshToken, csrfToken });

      return reply.status(200).send({
        success: true,
        token: data.token,
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        csrfToken
      });
    }
  );

  // Logout Route (Single Device Session Revocation)
  fastify.post(
    '/auth/logout',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            refreshToken: { type: 'string', minLength: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      const refreshToken = request.cookies.refresh_token || (request.body && request.body.refreshToken);
      const useCase = container.resolve('LogoutUseCase');
      const result = await useCase.execute({ refreshToken });

      clearAuthCookies(reply);

      if (result.isFailure) {
        return reply.status(400).send({ success: false, error: result.error });
      }

      return reply.status(200).send({ success: true });
    }
  );

  // Slug Availability Check Route
  fastify.get(
    '/auth/check-slug',
    {
      schema: {
        querystring: {
          type: 'object',
          required: ['slug'],
          properties: {
            slug: { type: 'string', minLength: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      const tenantRepository = container.resolve('TenantRepository');
      const normalizedSlug = TenantSlug.normalize(request.query.slug);
      if (!TenantSlug.isValid(normalizedSlug) || normalizedSlug.length > 63) {
        return reply.status(200).send({
          success: true,
          slug: normalizedSlug,
          available: false,
          reason: 'Subdomain must be 3–63 characters using letters, numbers, and hyphens.'
        });
      }

      const existingTenant = await tenantRepository.findBySlug(normalizedSlug);
      return reply.status(200).send({
        success: true,
        slug: normalizedSlug,
        available: !existingTenant
      });
    }
  );

  // Public Tenant Lookup by Slug
  fastify.get(
    '/tenants/:slug',
    {
      schema: {
        params: {
          type: 'object',
          required: ['slug'],
          properties: {
            slug: { type: 'string', minLength: 1, maxLength: 100 }
          }
        }
      }
    },
    async (request, reply) => {
      try {
        const tenantRepository = container.resolve('TenantRepository');
        const normalizedSlug = TenantSlug.normalize(request.params.slug);
        const tenant = await tenantRepository.findBySlug(normalizedSlug);
        if (tenant?.status !== 'ACTIVE') {
          return reply.status(404).send({ success: false, error: 'Institution not found' });
        }
        return reply.status(200).send({
          success: true,
          data: {
            id: tenant.id,
            name: tenant.name,
            slug: typeof tenant.slug === 'object' ? (tenant.slug?.value || tenant.slug?.props?.value || normalizedSlug) : (tenant.slug || normalizedSlug),
            settings: tenant.settingsJson || tenant.settings_json || {}
          }
        });
      } catch (err) {
        return reply.code(500).send({ success: false, error: 'Could not load the institution.' });
      }
    }
  );

  // User Registration Route (Bcrypt Password Hashing & Neon Database Save)
  fastify.post(
    '/auth/register',
    {
      config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password', 'name'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 8 },
            name: { type: 'string', minLength: 1 },
            institutionName: { type: 'string' },
            slug: { type: 'string', maxLength: 63 },
            branchName: { type: 'string' },
            phone: { type: 'string' },
            timezone: { type: 'string' },
            language: { type: 'string' },
            settingsJson: tenantSettingsSchema
          }
        }
      }
    },
    async (request, reply) => {
      try {
        const outcome = await container.resolve('DatabaseClient').transaction(async () => {
          const result = await container.resolve('RegisterUserUseCase').execute(request.body);
          if (result.isFailure) throw new RegistrationRejected(result.error);
          const user = result.getValue();

          const name = request.body.institutionName?.trim() || `${user.name}'s Workspace`;
          const requestedSlug = request.body.slug && TenantSlug.normalize(request.body.slug);
          const suffix = user.id.replace(/-/g, '').slice(0, 6);
          const generatedSlug = TenantSlug.fromName(name).slice(0, 56).replace(/-$/, '') || 'workspace';
          const slug = requestedSlug || `${generatedSlug}-${suffix}`;
          const tenantResult = await container.resolve('CreateTenantUseCase').execute({
            name,
            slug,
            ownerUserId: user.id,
            orgName: request.body.branchName || 'Main Campus',
            settingsJson: request.body.settingsJson || {}
          });
          if (tenantResult.isFailure) throw new RegistrationRejected(tenantResult.error);
          const { tenant } = tenantResult.getValue();

          await container.resolve('OutboxRepository').create({
            eventName: 'UserRegistered',
            aggregateType: 'User',
            aggregateId: user.id,
            payload: { id: user.id, email: user.email, name: user.name, tenantId: tenant.id }
          });
          return { success: true, data: user, tenant };
        });
        return reply.code(201).send(outcome);
      } catch (error) {
        if (error instanceof RegistrationRejected) {
          return reply.code(400).send({ success: false, error: error.message });
        }
        if (error.code === '23505') {
          return reply.code(409).send({ success: false, error: 'An account or workspace with those details already exists.' });
        }
        request.log.error({ err: error }, 'Registration failed');
        return reply.code(500).send({ success: false, error: 'Could not create the account and workspace.' });
      }
    }
  );

  // Verify Student Activation Token
  fastify.get(
    '/auth/verify-activation-token',
    {
      schema: {
        querystring: {
          type: 'object',
          required: ['token'],
          properties: {
            token: { type: 'string', minLength: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      const tokenService = container.resolve('TokenService');
      const decoded = verifyStudentActivation(tokenService, request.query.token);
      const user = decoded && await container.resolve('UserRepository').findById(decoded.userId);
      if (!user || user.status !== 'ACTIVE' || (user.email?.value || user.email) !== decoded.email ||
          user.passwordHash !== activationPasswordHash(decoded.nonce)) {
        return reply.status(400).send({
          success: false,
          error: 'Activation token is invalid or has expired.'
        });
      }

      let tenantName = 'EducationOS Campus';
      try {
        const tenantRepo = container.resolve('TenantRepository');
        const tenant = await tenantRepo.findById(decoded.tenantId);
        if (tenant) tenantName = tenant.name;
      } catch (e) {}

      return reply.send({
        success: true,
        userId: decoded.userId,
        email: decoded.email,
        name: user.name,
        tenantId: decoded.tenantId,
        tenantName
      });
    }
  );

  // Student Account Activation / Set Password
  fastify.post(
    '/auth/activate',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: {
          type: 'object',
          required: ['token', 'password'],
          properties: {
            token: { type: 'string', minLength: 1 },
            password: { type: 'string', minLength: 8 }
          }
        }
      }
    },
    async (request, reply) => {
      const tokenService = container.resolve('TokenService');
      const decoded = verifyStudentActivation(tokenService, request.body.token);
      if (!decoded) {
        return reply.status(400).send({
          success: false,
          error: 'Activation token is invalid or has expired.'
        });
      }

      const passwordHasher = container.resolve('PasswordHasher');
      const userRepo = container.resolve('UserRepository');
      const newHash = await passwordHasher.hash(request.body.password);

      const consumed = await userRepo.consumeStudentActivation(
        decoded.userId, decoded.email, activationPasswordHash(decoded.nonce), newHash
      );
      if (!consumed) {
        return reply.status(400).send({
          success: false,
          error: 'Activation token is invalid or has expired.'
        });
      }

      const roleAssignmentRepository = container.resolve('RoleAssignmentRepository');
      const user = await userRepo.findById(decoded.userId);
      const tenants = await roleAssignmentRepository.findTenantsWithRolesForUser(decoded.userId);

      const accessToken = tokenService.generateToken(
        {
          userId: decoded.userId,
          email: decoded.email,
          name: user ? user.name : decoded.email.split('@')[0]
        },
        { expiresIn: '15m' }
      );

      const crypto = require('crypto');
      const refreshToken = crypto.randomBytes(40).toString('hex');
      const refreshTokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      const userSessionRepository = container.resolve('UserSessionRepository');
      if (userSessionRepository) {
        await userSessionRepository.create({
          id: crypto.randomUUID(),
          userId: decoded.userId,
          refreshTokenHash,
          userAgent: request.headers['user-agent'],
          ipAddress: request.ip,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        });
      }

      const csrfToken = generateCsrfToken();
      setAuthCookies(reply, { accessToken, refreshToken, csrfToken });

      return reply.status(200).send({
        success: true,
        message: 'Account activated successfully.',
        accessToken,
        refreshToken,
        csrfToken,
        token: accessToken,
        user: {
          id: decoded.userId,
          email: decoded.email,
          name: user ? user.name : decoded.email.split('@')[0]
        },
        tenants,
        tenantId: decoded.tenantId
      });
    }
  );

  // Queue password reset delivery. The response does not depend on account existence.
  fastify.post(
    '/auth/forgot-password',
    {
      config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
      schema: {
        body: {
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email' }
          }
        }
      }
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      reply.header('Cache-Control', 'no-store');

      try {
        getPasswordResetBaseUrl();
      } catch (err) {
        request.log.error(err.message);
        return reply.send(passwordResetRequestAcknowledgment);
      }

      try {
        const user = await container.resolve('UserRepository').findByEmail(email);
        if (user) {
          const recipient = user.email?.value || user.email;
          const resetToken = randomBytes(32).toString('hex');
          await container.resolve('PasswordResetTokenRepository').create({
            userId: user.id,
            tokenHash: hashResetToken(resetToken),
            expiresAt: new Date(Date.now() + 60 * 60 * 1000)
          });
          await container.resolve('OutboxRepository').create({
            eventName: 'PasswordResetRequested',
            aggregateType: 'User',
            aggregateId: user.id,
            payload: {
              email: recipient,
              name: user.name || recipient.split('@')[0],
              resetToken
            }
          });
        }
      } catch {
        request.log.error('Failed to queue password reset email.');
      }

      return reply.send(passwordResetRequestAcknowledgment);
    }
  );

  async function verifyResetToken(request, reply) {
    reply.header('Cache-Control', 'no-store');
    const token = request.method === 'POST' ? request.body.token : request.query.token;
    const record = await container.resolve('PasswordResetTokenRepository').findActiveByTokenHash(hashResetToken(token));
    if (!record) {
      return reply.status(400).send({
        success: false,
        error: 'Password reset link is invalid or has expired. Please request a new one.'
      });
    }

    const user = await container.resolve('UserRepository').findById(record.userId);
    if (!user) {
      return reply.status(404).send({
        success: false,
        error: 'Account associated with this link could not be found.'
      });
    }

    return reply.send({
      success: true,
      userId: record.userId,
      email: user.email?.value || user.email,
      name: user.name
    });
  }

  const resetTokenSchema = {
    type: 'object',
    required: ['token'],
    additionalProperties: false,
    properties: {
      token: { type: 'string', minLength: 1, maxLength: 512 }
    }
  };
  fastify.post('/auth/verify-reset-token', {
    config: { rateLimit: { max: 15, timeWindow: '1 minute' } },
    schema: { body: resetTokenSchema }
  }, verifyResetToken);
  fastify.get('/auth/verify-reset-token', {
    config: { rateLimit: { max: 15, timeWindow: '1 minute' } },
    schema: { querystring: resetTokenSchema }
  }, verifyResetToken);

  // Reset Password with Verified Token
  fastify.post(
    '/auth/reset-password',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: {
          type: 'object',
          required: ['token', 'password'],
          additionalProperties: false,
          properties: {
            token: { type: 'string', minLength: 1, maxLength: 512 },
            password: { type: 'string', minLength: 8, maxLength: 128 }
          }
        }
      }
    },
    async (request, reply) => {
      const { token, password } = request.body;
      const tokenRepo = container.resolve('PasswordResetTokenRepository');
      const tokenHash = hashResetToken(token);
      const activeRecord = await tokenRepo.findActiveByTokenHash(tokenHash);
      if (!activeRecord) {
        return reply.status(400).send({
          success: false,
          error: 'Password reset link is invalid or has expired. Please request a new one.'
        });
      }

      const passwordHasher = container.resolve('PasswordHasher');
      const userRepo = container.resolve('UserRepository');
      const newHash = await passwordHasher.hash(password);
      const consumed = await tokenRepo.consumeByTokenHash(tokenHash);
      if (!consumed) {
        return reply.status(400).send({
          success: false,
          error: 'Password reset link is invalid or has expired. Please request a new one.'
        });
      }

      if (typeof userRepo.updatePassword === 'function') {
        await userRepo.updatePassword(consumed.userId, newHash);
      } else {
        const user = await userRepo.findById(consumed.userId);
        if (user) {
          user.updatePassword(newHash);
          await userRepo.save(user);
        }
      }

      // Security practice: Revoke all existing sessions for this user
      try {
        const userSessionRepository = container.resolve('UserSessionRepository');
        if (userSessionRepository && typeof userSessionRepository.revokeAllForUser === 'function') {
          await userSessionRepository.revokeAllForUser(consumed.userId);
        }
      } catch (sessionErr) {
        request.log.warn(`[ResetPassword] Failed to revoke active sessions for user ${consumed.userId}: ${sessionErr.message}`);
      }

      return reply.status(200).send({
        success: true,
        message: 'Your password has been successfully reset. You can now sign in with your new password.'
      });
    }
  );

  // ---------------------------------------------------------------------------
  // PUBLIC TENANT STOREFRONT ENDPOINTS
  // ---------------------------------------------------------------------------

  // 1. Get Tenant Public Storefront Profile
  fastify.get(
    '/storefront/:slug',
    {
      schema: {
        params: {
          type: 'object',
          required: ['slug'],
          properties: {
            slug: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
      const { slug } = request.params;
      const tenantRepo = container.resolve('TenantRepository');
      const tenant = await tenantRepo.findBySlug(slug);

      if (tenant?.status !== 'ACTIVE') {
        return reply.status(404).send({
          success: false,
          error: 'Institution storefront not found.'
        });
      }

      const settings = tenant.settingsJson || {};
      const branding = { ...settings, ...settings.branding };
      return reply.status(200).send({
        success: true,
        tenant: {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug?.value || tenant.slug,
          status: tenant.status,
          branding: {
            tagline: branding.tagline || 'Excellence in Online Education',
            description: branding.description || '',
            primaryColor: branding.primaryColor || '#6366f1',
            accentColor: branding.accentColor || '#10b981',
            logoUrl: branding.logoUrl || null,
            bannerUrl: branding.bannerUrl || null,
            socialProof: branding.socialProof || null
          }
        }
      });
    }
  );

  // 2. List Public Courses for Tenant Storefront
  fastify.get(
    '/storefront/:slug/courses',
    {
      schema: {
        params: {
          type: 'object',
          required: ['slug'],
          properties: {
            slug: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
      const { slug } = request.params;
      const tenantRepo = container.resolve('TenantRepository');
      const tenant = await tenantRepo.findBySlug(slug);

      if (tenant?.status !== 'ACTIVE') {
        return reply.status(404).send({
          success: false,
          error: 'Institution storefront not found.'
        });
      }

      const courseRepo = container.resolve('CourseRepository');
      const courses = await courseRepo.findByTenantId(tenant.id);

      const publicCourses = (courses || [])
        .filter(isPublishedPublicCourse)
        .map((c) => {
          const props = c.props || {};
          return {
            id: c.id,
            title: c.title,
            code: c.code?.value || c.code,
            slug: c.slug || Course.slugify(c.title),
            shortDescription: c.shortDescription || '',
            description: c.description || '',
            level: c.level || 'ALL_LEVELS',
            language: c.language || 'en',
            credits: c.credits || 3,
            thumbnailUrl: c.thumbnailUrl || null,
            price: c.priceCents ?? 4900,
            currency: props.currency || 'USD'
          };
        });

      return reply.status(200).send({
        success: true,
        count: publicCourses.length,
        courses: publicCourses
      });
    }
  );

  // 3. Get Single Public Course with Modules Syllabus
  fastify.get(
    '/storefront/:slug/courses/:courseId',
    {
      schema: {
        params: {
          type: 'object',
          required: ['slug', 'courseId'],
          properties: {
            slug: { type: 'string' },
            courseId: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
      const { slug, courseId } = request.params;
      const tenantRepo = container.resolve('TenantRepository');
      const tenant = await tenantRepo.findBySlug(slug);

      if (tenant?.status !== 'ACTIVE') {
        return reply.status(404).send({
          success: false,
          error: 'Institution storefront not found.'
        });
      }

      const courseRepo = container.resolve('CourseRepository');
      const course = isUuid(courseId)
        ? await courseRepo.findById(courseId)
        : await courseRepo.findPublicByCodeOrSlug(courseId, tenant.id);

      if (!isPublishedPublicCourse(course) || course.tenantId !== tenant.id) {
        return reply.status(404).send({
          success: false,
          error: 'Course not found in this institution.'
        });
      }

      const moduleRepo = container.resolve('LessonModuleRepository');
      const modules = await moduleRepo.findByCourseId(course.id);

      const previewUrls = (modules || []).filter((module, index) => index === 0 || module.props?.isPreview)
        .map((module) => module.contentUrl).filter(Boolean);
      const managedMedia = previewUrls.length
        ? await mediaUrlsForCourse(container.resolve('DatabaseClient'), course.tenantId, previewUrls)
        : new Map();

      const publicModules = (modules || []).map((m, idx) => {
        const isPreview = Boolean((idx === 0 || m.props?.isPreview) && m.contentUrl &&
          !managedMedia.has(m.contentUrl) && !/(?:^|\/)uploads\//.test(m.contentUrl));
        return {
          id: m.id,
          title: m.title,
          contentType: m.contentType || 'VIDEO',
          order: m.order || idx + 1,
          isPreview,
          contentUrl: isPreview ? m.contentUrl : null
        };
      });

      const props = course.props || {};
      return reply.status(200).send({
        success: true,
        course: {
          id: course.id,
          title: course.title,
          code: course.code?.value || course.code,
          slug: course.slug || Course.slugify(course.title),
          shortDescription: course.shortDescription || '',
          description: course.description || '',
          level: course.level || 'ALL_LEVELS',
          language: course.language || 'en',
          credits: course.credits || 3,
          thumbnailUrl: course.thumbnailUrl || null,
          price: course.priceCents ?? 4900,
          currency: props.currency || 'USD',
          modulesCount: publicModules.length,
          modules: publicModules
        }
      });
    }
  );

  // 4. Free public course enrollment
  const guestEnrollmentBody = {
    type: 'object',
    required: ['email', 'name'],
    properties: {
      email: { type: 'string', format: 'email' },
      name: { type: 'string', minLength: 1, maxLength: 150 }
    }
  };

  async function enrollGuest(request, reply) {
    const courseId = request.params.courseId || request.body.courseId;
    const tenant = request.params.slug
      ? await container.resolve('TenantRepository').findBySlug(request.params.slug)
      : undefined;
    const course = isUuid(courseId) && (!request.params.slug || tenant)
      ? await container.resolve('CourseRepository').findById(courseId)
      : null;
    if (!(await requireFreePublicCourse(container, reply, course, tenant))) return;

    const result = await container.resolve('EnrollStudentUseCase').execute({
      tenantId: course.tenantId,
      courseId: course.id,
      studentEmail: request.body.email.trim().toLowerCase(),
      studentName: request.body.name?.trim(),
      newStudentOnly: true
    });
    if (result.isFailure) return reply.code(400).send({ success: false, error: 'Could not request enrollment.' });
    const enrollment = result.getValue();
    if (enrollment) await queueEnrollmentInvitation({ container, request, enrollment, course });
    return reply.code(202).send({
      success: true,
      message: 'Check your email for an activation link, or sign in if you already have an account.'
    });
  }

  const guestEnrollmentLimit = { rateLimit: { max: 5, timeWindow: '15 minutes' } };

  fastify.post('/storefront/:slug/enroll', {
    config: guestEnrollmentLimit,
    schema: {
      params: {
        type: 'object',
        required: ['slug'],
        properties: { slug: { type: 'string', minLength: 1, maxLength: 100 } }
      },
      body: {
        ...guestEnrollmentBody,
        required: ['email', 'courseId'],
        properties: { ...guestEnrollmentBody.properties, courseId: { type: 'string', format: 'uuid' } }
      }
    }
  }, enrollGuest);

  fastify.post('/courses/:courseId/enroll', {
    config: guestEnrollmentLimit,
    schema: {
      params: {
        type: 'object',
        required: ['courseId'],
        properties: { courseId: { type: 'string', format: 'uuid' } }
      },
      body: guestEnrollmentBody
    }
  }, enrollGuest);

  fastify.post('/courses/:courseId/self-enroll', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: {
      params: {
        type: 'object',
        required: ['courseId'],
        properties: { courseId: { type: 'string', format: 'uuid' } }
      }
    },
    onRequest: [async (request) => { request.container = container; }, authenticateJWT]
  }, async (request, reply) => {
    const courseId = request.params.courseId;
    const course = isUuid(courseId) ? await container.resolve('CourseRepository').findById(courseId) : null;
    if (!(await requireFreePublicCourse(container, reply, course))) return;

    const userId = getUserId(request);
    const user = userId && await container.resolve('UserRepository').findById(userId);
    if (user?.status !== 'ACTIVE') {
      return reply.code(403).send({ success: false, error: 'An active student account is required.' });
    }
    const result = await container.resolve('EnrollStudentUseCase').execute({
      tenantId: course.tenantId, courseId: course.id, studentUserId: user.id, idempotent: true
    });
    if (result.isFailure) return reply.code(400).send({ success: false, error: result.error });
    return reply.send({ success: true, tenantId: course.tenantId, courseId: course.id });
  });

  // ---------------------------------------------------------------------------
  // GLOBAL PUBLIC CATALOG COURSES
  // ---------------------------------------------------------------------------

  // 5. Global Public Courses Catalog
  fastify.get(
    '/courses',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            search: { type: 'string', maxLength: 150 },
            tenantId: { type: 'string', format: 'uuid' },
            tenantSlug: { type: 'string', maxLength: 255 },
            level: { type: 'string', maxLength: 50 },
            limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
            offset: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 }
          }
        }
      }
    },
    async (request, reply) => {
      try {
        const { search, tenantId, tenantSlug, level, limit, offset } = request.query;
        let targetTenantId = tenantId;
        if (!targetTenantId && tenantSlug) {
          const tenant = await container.resolve('TenantRepository').findBySlug(tenantSlug);
          if (tenant?.status !== 'ACTIVE') {
            return reply.send({ success: true, count: 0, data: [], institutions: [] });
          }
          targetTenantId = tenant.id;
        }

        const result = await container.resolve('CourseRepository').listPublic({
          tenantId: targetTenantId,
          level: level && !['ALL', 'ALL_LEVELS'].includes(level) ? level : null,
          search: search?.trim() || null,
          limit,
          offset
        });
        return reply.send({
          success: true,
          count: result.count,
          institutions: result.institutions,
          data: result.courses.map(({ course, institution }) => ({
            id: course.id,
            tenantId: course.tenantId,
            title: course.title,
            code: course.code.value,
            slug: course.slug || Course.slugify(course.title),
            shortDescription: course.shortDescription || '',
            description: course.description || '',
            thumbnailUrl: course.thumbnailUrl || null,
            level: course.level,
            language: course.language,
            credits: course.credits,
            status: course.status,
            price: course.priceCents,
            currency: 'USD',
            institution,
            teacher: { name: 'Academic Faculty', title: 'Lead Instructor' }
          }))
        });
      } catch (err) {
        request.log.error({ err }, 'Public courses fetch failed');
        return reply.code(500).send({ success: false, error: 'Failed to load courses.', data: [], institutions: [] });
      }
    }
  );

  // 6. Get Single Public Course by ID
  fastify.get(
    '/courses/:courseId',
    async (request, reply) => {
      try {
        const { courseId } = request.params;
        const courseRepo = container.resolve('CourseRepository');
        const tenantRepo = container.resolve('TenantRepository');
        const moduleRepo = container.resolve('LessonModuleRepository');

        const course = isUuid(courseId)
          ? await courseRepo.findById(courseId)
          : await courseRepo.findPublicByCodeOrSlug(courseId);

        if (!isPublishedPublicCourse(course)) {
          return reply.status(404).send({
            success: false,
            error: 'Course not found'
          });
        }

        let tenantInfo = null;
        if (course.tenantId) {
          try {
            const t = await tenantRepo.findById(course.tenantId);
            if (t?.status === 'ACTIVE') {
              tenantInfo = {
                id: t.id,
                name: t.name,
                slug: t.slug?.value || t.slug
              };
            }
          } catch (e) {}
        }

        if (!tenantInfo) return reply.code(404).send({ success: false, error: 'Course not found.' });

        let modules = [];
        try {
          if (moduleRepo && typeof moduleRepo.findByCourseId === 'function') {
            const rawModules = await moduleRepo.findByCourseId(course.id);
            modules = (rawModules || []).map((m, idx) => ({
              id: m.id,
              title: m.title,
              contentType: m.contentType || 'VIDEO',
              order: m.order || idx + 1,
              isPreview: idx === 0 || Boolean(m.props?.isPreview)
            }));
          }
        } catch (mErr) {}

        const props = course.props || {};
        return reply.status(200).send({
          success: true,
          data: {
            id: course.id,
            tenantId: course.tenantId,
            title: course.title,
            code: course.code?.value || course.code,
            slug: course.slug || Course.slugify(course.title),
            shortDescription: course.shortDescription || '',
            description: course.description || '',
            thumbnailUrl: course.thumbnailUrl || null,
            level: course.level || 'ALL_LEVELS',
            language: course.language || 'en',
            credits: course.credits !== undefined ? course.credits : 3,
            status: course.status,
            price: course.priceCents ?? 4900,
            currency: props.currency || 'USD',
            institution: tenantInfo || {
              id: course.tenantId || 'apex-sys',
              name: 'Autonomous Campus Branch',
              slug: 'campus'
            },
            teacher: {
              name: 'Academic Faculty',
              title: 'Lead Instructor'
            },
            modules
          }
        });
      } catch (err) {
        request.log.error(`Public course detail error: ${err.message}`);
        return reply.status(500).send({
          success: false,
          error: 'Could not load the course.'
        });
      }
    }
  );
}

module.exports = publicRoutes;
