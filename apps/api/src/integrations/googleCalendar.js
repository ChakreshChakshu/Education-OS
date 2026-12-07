const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const jwt = require('jsonwebtoken');

const calendarScope = 'https://www.googleapis.com/auth/calendar.events.owned';
const meetScope = 'https://www.googleapis.com/auth/meetings.space.settings';
const calendarEvents = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const meetApi = 'https://meet.googleapis.com/v2/';

class GoogleCalendarError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

function configuration(env = process.env) {
  const { GOOGLE_CALENDAR_CLIENT_ID: clientId, GOOGLE_CALENDAR_CLIENT_SECRET: clientSecret,
    GOOGLE_CALENDAR_REDIRECT_URI: redirectUri, GOOGLE_CALENDAR_TOKEN_KEY: tokenKey } = env;
  if (!clientId || !clientSecret || !/^[0-9a-f]{64}$/i.test(tokenKey || '')) return null;
  try {
    const url = new URL(redirectUri);
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !local) || url.pathname !== '/google-calendar/callback' ||
        url.search || url.hash || url.username || url.password) return null;
    return { clientId, clientSecret, redirectUri: url.href, tokenKey: Buffer.from(tokenKey, 'hex') };
  } catch {
    return null;
  }
}

const digest = value => createHash('sha256').update(value);

function authorization(config) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code',
    scope: ['openid', 'email', calendarScope, meetScope].join(' '), access_type: 'offline',
    prompt: 'consent select_account', state,
    code_challenge: digest(verifier).digest('base64url'), code_challenge_method: 'S256'
  });
  return { url: url.href, stateHash: digest(state).digest('hex'), verifier };
}

function encryptRefresh(config, context, token) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.tokenKey, iv);
  cipher.setAAD(Buffer.from(context));
  const sealed = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url');
}

function decryptRefresh(config, context, value) {
  try {
    const bytes = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', config.tokenKey, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw new GoogleCalendarError('Reconnect your Google account to manage this class.', 409);
  }
}

async function request(url, { token, method = 'GET', body, accept = [] } = {}) {
  try {
    const json = body && !(body instanceof URLSearchParams);
    const response = await fetch(url, {
      redirect: 'error', method, signal: AbortSignal.timeout(3500),
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(json && { 'Content-Type': 'application/json' }) },
      body: json ? JSON.stringify(body) : body
    });
    if (accept.includes(response.status)) return { status: response.status };
    if (response.status === 401) {
      throw new GoogleCalendarError('Reconnect your Google account and try again.', 409);
    }
    if (!response.ok) {
      throw new GoogleCalendarError('Google could not complete the request. Check Calendar and Meet access, then retry.');
    }
    return response.status === 204 || method === 'DELETE' ? null : await response.json();
  } catch (error) {
    if (error instanceof GoogleCalendarError) throw error;
    throw new GoogleCalendarError('Google did not respond. Try again.');
  }
}

function tokens(config, params) {
  return request('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({
      client_id: config.clientId, client_secret: config.clientSecret, ...params
    })
  });
}

async function exchange(config, code, verifier) {
  const response = await tokens(config, {
    grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: config.redirectUri
  });
  const scopes = new Set((response.scope || '').split(' '));
  if (!response.access_token || !response.refresh_token || !scopes.has(calendarScope) || !scopes.has(meetScope)) {
    throw new GoogleCalendarError('Grant Calendar and Meet access to connect your Google account.', 400);
  }
  // Only decode the ID token from Google's direct, client-authenticated HTTPS exchange.
  const account = response.id_token && jwt.decode(response.id_token);
  if (!account?.sub || account.email_verified !== true || !account.email ||
      account.aud !== config.clientId || !['https://accounts.google.com', 'accounts.google.com'].includes(account.iss) ||
      !(account.exp > Date.now() / 1000)) {
    throw new GoogleCalendarError('Connect a verified Google account.', 400);
  }
  return { subject: account.sub, email: account.email, refreshToken: response.refresh_token };
}

async function accessToken(config, context, credential) {
  const refreshToken = decryptRefresh(config, context, credential.encrypted_refresh_token);
  // Rejected refresh grants are normally HTTP 400. Let the instructor reconnect.
  const response = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', accept: [400], body: new URLSearchParams({
      client_id: config.clientId, client_secret: config.clientSecret,
      grant_type: 'refresh_token', refresh_token: refreshToken
    })
  });
  if (!response.access_token) throw new GoogleCalendarError('Reconnect your Google account and try again.', 409);
  return response.access_token;
}

function scheduleBody({ title, startsAt, endsAt }) {
  return { summary: title, start: { dateTime: startsAt }, end: { dateTime: endsAt } };
}

const eventEndpoint = eventId => `${calendarEvents}/${encodeURIComponent(eventId)}`;
const meetCode = value => /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?(?:[?#].*)?$/i.exec(value?.trim())?.[1]?.toLowerCase();

async function createClass(token, requestKey, schedule, emails) {
  // A stable Calendar ID lets retries recover an event if the response or local commit was lost.
  const eventId = `eos${digest(requestKey).digest('hex')}`;
  const conferenceData = { createRequest: { requestId: eventId, conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  let event = await request(`${calendarEvents}?conferenceDataVersion=1`, {
    token, method: 'POST', accept: [409], body: { id: eventId, ...scheduleBody(schedule), conferenceData }
  });
  if (event.status === 409) event = await request(eventEndpoint(eventId), { token });
  for (let attempt = 0; attempt < 3 && event.conferenceData?.createRequest?.status?.statusCode === 'pending'; attempt++) {
    await delay(350);
    event = await request(eventEndpoint(eventId), { token });
  }
  const code = meetCode(event.hangoutLink);
  if (!code) throw new GoogleCalendarError('Google has not supplied a Meet link. Retry, or schedule with a pasted link.');
  try {
    const space = await request(`${meetApi}spaces/${code}`, { token });
    if (/^spaces\/[a-zA-Z0-9_-]+$/.test(space.name || '')) {
      await request(`${meetApi}${space.name}?updateMask=config.accessType`, {
        token, method: 'PATCH', body: { config: { accessType: 'RESTRICTED' } }
      });
    }
  } catch (error) {
    // Personal Google accounts may not support Workspace RESTRICTED Meet spaces;
    // still invite only enrolled batch emails with guest invites disabled.
    if (error instanceof GoogleCalendarError && error.statusCode === 409) throw error;
  }
  // Add the batch only after Google confirms the meeting's admission policy.
  await request(`${eventEndpoint(eventId)}?sendUpdates=all`, {
    token, method: 'PATCH', body: {
      ...scheduleBody(schedule), attendees: emails.map(email => ({ email })),
      guestsCanInviteOthers: false, guestsCanSeeOtherGuests: false
    }
  });
  return { eventId, meetUrl: `https://meet.google.com/${code}` };
}

function rescheduleClass(token, eventId, schedule) {
  return request(`${eventEndpoint(eventId)}?sendUpdates=all`, { token, method: 'PATCH', body: scheduleBody(schedule) });
}

function cancelClass(token, eventId) {
  return request(`${eventEndpoint(eventId)}?sendUpdates=all`, { token, method: 'DELETE', accept: [404, 410] });
}

module.exports = { configuration, authorization, digest, exchange, encryptRefresh, accessToken,
  meetCode, createClass, rescheduleClass, cancelClass, GoogleCalendarError };
