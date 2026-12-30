"use client";

import { ApiClient } from "@/lib/api";

const ANNOUNCEMENTS_PREFIX = "eos_mock_announcements_v1:";
const NOTIFICATIONS_PREFIX = "eos_mock_notifications_v1:";

export const ANNOUNCEMENTS_CHANGED_EVENT = "eos_announcements_changed";
export const NOTIFICATIONS_CHANGED_EVENT = "eos_notifications_changed";

function isBrowser() {
  return typeof window !== "undefined";
}

function makeId(prefix) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// Fall back to localStorage only when the backend endpoints aren't implemented yet
// (HTTP 404 / 501) or the request fails at the network layer. Real 400/401/403
// responses from a live backend are surfaced directly.
function shouldUseMockFallback(res) {
  if (!res || res.success) return false;
  return res.status === 404 || res.status === 501 || res.status === 0;
}

const ADMIN_ROLES = new Set(["ADMIN", "OWNER", "SUPER_ADMIN"]);
const INSTRUCTOR_ROLES = new Set(["INSTRUCTOR", "TEACHER", "FACULTY"]);

function getHighestRole({ user, activeTenant }) {
  const candidates = [];
  if (activeTenant?.role) candidates.push(activeTenant.role);
  if (Array.isArray(activeTenant?.roles)) candidates.push(...activeTenant.roles);
  if (user?.role) candidates.push(user.role);
  if (Array.isArray(user?.roles)) candidates.push(...user.roles);

  const normalized = candidates.map((r) => String(r || "").toUpperCase()).filter(Boolean);
  if (normalized.some((r) => ADMIN_ROLES.has(r))) return "ADMIN";
  if (normalized.some((r) => INSTRUCTOR_ROLES.has(r))) return "INSTRUCTOR";
  return "STUDENT";
}

export function resolveAnnouncementRole({ user, activeTenant, portalMode }) {
  const actualRole = getHighestRole({ user, activeTenant });
  const isStaff = actualRole === "ADMIN" || actualRole === "INSTRUCTOR";

  if (portalMode === "STUDENT") {
    return {
      role: "STUDENT",
      actualRole,
      isStaff,
      isPreviewingStudent: isStaff,
      canPost: false,
      canPostTenantWide: false,
      canManageAll: false,
      allowedScopes: []
    };
  }

  if (actualRole === "ADMIN") {
    return {
      role: "ADMIN",
      actualRole,
      isStaff: true,
      isPreviewingStudent: false,
      canPost: true,
      canPostTenantWide: true,
      canManageAll: true,
      allowedScopes: ["TENANT", "COURSE", "BATCH"]
    };
  }

  if (actualRole === "INSTRUCTOR") {
    return {
      role: "INSTRUCTOR",
      actualRole,
      isStaff: true,
      isPreviewingStudent: false,
      canPost: true,
      canPostTenantWide: false,
      canManageAll: false,
      allowedScopes: ["COURSE", "BATCH"]
    };
  }

  return {
    role: "STUDENT",
    actualRole,
    isStaff: false,
    isPreviewingStudent: false,
    canPost: false,
    canPostTenantWide: false,
    canManageAll: false,
    allowedScopes: []
  };
}

function getStorageKey(prefix, tenantId) {
  return `${prefix}${tenantId || "default"}`;
}

function emitEvent(name, detail = {}) {
  if (isBrowser()) {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }
}

function readJson(key, fallback) {
  if (!isBrowser()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in preview mode
  }
}

function buildSeedAnnouncements(tenantId, tenantName) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const campus = tenantName || "Campus";

  return [
    {
      id: `seed-ann-1-${tenantId || "default"}`,
      tenantId: tenantId || "default",
      scope: "TENANT",
      courseId: null,
      courseTitle: null,
      courseCode: null,
      batchId: null,
      batchName: null,
      title: `Welcome to the Spring Term at ${campus}`,
      body: "All course syllabi, video lectures, and assessment schedules are now live. Please review your enrolled modules and verify your profile email so you receive upcoming deadline notices.",
      priority: "IMPORTANT",
      isPinned: true,
      sendEmail: true,
      status: "PUBLISHED",
      authorUserId: "seed-admin",
      authorName: "Academic Office",
      authorRole: "ADMIN",
      publishedAt: new Date(now - 3 * hour).toISOString(),
      createdAt: new Date(now - 3 * hour).toISOString(),
      updatedAt: new Date(now - 3 * hour).toISOString()
    },
    {
      id: `seed-ann-2-${tenantId || "default"}`,
      tenantId: tenantId || "default",
      scope: "TENANT",
      courseId: null,
      courseTitle: null,
      courseCode: null,
      batchId: null,
      batchName: null,
      title: "Scheduled Maintenance Window — Sunday 02:00 UTC",
      body: "Video streaming and uploads will undergo a brief 20-minute upgrade this Sunday at 02:00 UTC. Saved progress and quiz history will remain unaffected.",
      priority: "URGENT",
      isPinned: false,
      sendEmail: true,
      status: "PUBLISHED",
      authorUserId: "seed-admin",
      authorName: "Platform Operations",
      authorRole: "ADMIN",
      publishedAt: new Date(now - 1 * day).toISOString(),
      createdAt: new Date(now - 1 * day).toISOString(),
      updatedAt: new Date(now - 1 * day).toISOString()
    },
    {
      id: `seed-ann-3-${tenantId || "default"}`,
      tenantId: tenantId || "default",
      scope: "TENANT",
      courseId: null,
      courseTitle: null,
      courseCode: null,
      batchId: null,
      batchName: null,
      title: "Draft: Mid-Term Assessment Guidelines",
      body: "Share updated submission rubrics and exam window times once finalized by department leads.",
      priority: "NORMAL",
      isPinned: false,
      sendEmail: false,
      status: "DRAFT",
      authorUserId: "seed-admin",
      authorName: "Academic Office",
      authorRole: "ADMIN",
      publishedAt: null,
      createdAt: new Date(now - 2 * day).toISOString(),
      updatedAt: new Date(now - 2 * day).toISOString()
    }
  ];
}

function buildSeedNotifications(tenantId, tenantName) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const campus = tenantName || "Campus";

  return [
    {
      id: `seed-notif-1-${tenantId || "default"}`,
      tenantId: tenantId || "default",
      type: "ANNOUNCEMENT_PUBLISHED",
      category: "ANNOUNCEMENT",
      title: `Welcome to the Spring Term at ${campus}`,
      body: "All course syllabi, video lectures, and assessment schedules are now live.",
      dataJson: {
        announcementId: `seed-ann-1-${tenantId || "default"}`,
        href: "/dashboard/announcements",
        priority: "IMPORTANT",
        scope: "TENANT"
      },
      readAt: null,
      createdAt: new Date(now - 3 * hour).toISOString()
    },
    {
      id: `seed-notif-2-${tenantId || "default"}`,
      tenantId: tenantId || "default",
      type: "ANNOUNCEMENT_PUBLISHED",
      category: "SYSTEM",
      title: "Scheduled Maintenance Window — Sunday 02:00 UTC",
      body: "Video streaming and uploads will undergo a brief 20-minute upgrade this Sunday.",
      dataJson: {
        announcementId: `seed-ann-2-${tenantId || "default"}`,
        href: "/dashboard/announcements",
        priority: "URGENT",
        scope: "TENANT"
      },
      readAt: null,
      createdAt: new Date(now - 1 * day).toISOString()
    },
    {
      id: `seed-notif-3-${tenantId || "default"}`,
      tenantId: tenantId || "default",
      type: "COURSE_UPDATED",
      category: "COURSE",
      title: "Curriculum Modules Updated",
      body: "New video lessons and readings are ready in your courses.",
      dataJson: {
        href: "/dashboard/courses",
        priority: "NORMAL",
        scope: "COURSE"
      },
      readAt: new Date(now - 2 * day).toISOString(),
      createdAt: new Date(now - 2 * day - 2 * hour).toISOString()
    }
  ];
}

function getLocalAnnouncements(tenantId, tenantName) {
  const key = getStorageKey(ANNOUNCEMENTS_PREFIX, tenantId);
  const existing = readJson(key, null);
  if (Array.isArray(existing)) return existing;
  const seeded = buildSeedAnnouncements(tenantId, tenantName);
  writeJson(key, seeded);
  return seeded;
}

function saveLocalAnnouncements(tenantId, items) {
  writeJson(getStorageKey(ANNOUNCEMENTS_PREFIX, tenantId), items);
  emitEvent(ANNOUNCEMENTS_CHANGED_EVENT, { tenantId });
}

function getLocalNotifications(tenantId, tenantName) {
  const key = getStorageKey(NOTIFICATIONS_PREFIX, tenantId);
  const existing = readJson(key, null);
  if (Array.isArray(existing)) return existing;
  const seeded = buildSeedNotifications(tenantId, tenantName);
  writeJson(key, seeded);
  return seeded;
}

function saveLocalNotifications(tenantId, items) {
  writeJson(getStorageKey(NOTIFICATIONS_PREFIX, tenantId), items);
  emitEvent(NOTIFICATIONS_CHANGED_EVENT, { tenantId });
}

function sortAnnouncements(items) {
  return [...items].sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
      return a.isPinned ? -1 : 1;
    }
    const timeA = new Date(a.publishedAt || a.createdAt || 0).getTime();
    const timeB = new Date(b.publishedAt || b.createdAt || 0).getTime();
    return timeB - timeA;
  });
}

function pushLocalNotificationForAnnouncement(tenantId, tenantName, announcement) {
  if (announcement.status !== "PUBLISHED") return;
  const notifications = getLocalNotifications(tenantId, tenantName);
  const dedupeMatch = notifications.some(
    (n) => n.dataJson?.announcementId === announcement.id
  );
  if (dedupeMatch) return;

  const href =
    announcement.scope === "COURSE" || announcement.scope === "BATCH"
      ? announcement.courseId
        ? `/dashboard/courses/${announcement.courseId}?tab=announcements`
        : "/dashboard/announcements"
      : "/dashboard/announcements";

  const newNotification = {
    id: makeId("notif"),
    tenantId: tenantId || "default",
    type: "ANNOUNCEMENT_PUBLISHED",
    category: "ANNOUNCEMENT",
    title: announcement.title,
    body: announcement.body.length > 140 ? `${announcement.body.slice(0, 140)}...` : announcement.body,
    dataJson: {
      announcementId: announcement.id,
      courseId: announcement.courseId || null,
      batchId: announcement.batchId || null,
      priority: announcement.priority || "NORMAL",
      scope: announcement.scope || "TENANT",
      href
    },
    readAt: null,
    createdAt: new Date().toISOString()
  };

  saveLocalNotifications(tenantId, [newNotification, ...notifications]);
}

export async function listAnnouncements({ tenantId, tenantName, canViewDrafts = false, filters = {} }) {
  const res = await ApiClient.getAnnouncements(filters);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      return {
        success: true,
        source: "api",
        data: sortAnnouncements(Array.isArray(res.data) ? res.data : [])
      };
    }
    return { success: false, source: "api", error: res.error || "Failed to load announcements", data: [] };
  }

  let items = getLocalAnnouncements(tenantId, tenantName);

  if (!canViewDrafts) {
    items = items.filter((item) => item.status === "PUBLISHED");
  }
  if (filters.scope) {
    items = items.filter((item) => item.scope === filters.scope);
  }
  if (filters.courseId) {
    items = items.filter((item) => item.courseId === filters.courseId);
  }
  if (filters.batchId) {
    items = items.filter((item) => item.batchId === filters.batchId);
  }
  if (filters.status) {
    items = items.filter((item) => item.status === filters.status);
  }

  const sorted = sortAnnouncements(items);
  return {
    success: true,
    source: "fallback",
    data: filters.limit ? sorted.slice(0, filters.limit) : sorted
  };
}

export async function createAnnouncement({ tenantId, tenantName, user, role, payload }) {
  const res = await ApiClient.createAnnouncement(payload);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      emitEvent(ANNOUNCEMENTS_CHANGED_EVENT, { tenantId });
      if (payload.status === "PUBLISHED") {
        emitEvent(NOTIFICATIONS_CHANGED_EVENT, { tenantId });
      }
      return { success: true, source: "api", data: res.data };
    }
    return { success: false, source: "api", error: res.error || "Failed to create announcement" };
  }

  const now = new Date().toISOString();
  const status = payload.status === "DRAFT" ? "DRAFT" : "PUBLISHED";
  const record = {
    id: makeId("ann"),
    tenantId: tenantId || "default",
    scope: payload.scope || "TENANT",
    courseId: payload.courseId || null,
    courseTitle: payload.courseTitle || null,
    courseCode: payload.courseCode || null,
    batchId: payload.batchId || null,
    batchName: payload.batchName || null,
    title: payload.title.trim(),
    body: payload.body.trim(),
    priority: payload.priority || "NORMAL",
    isPinned: Boolean(payload.isPinned),
    sendEmail: Boolean(payload.sendEmail),
    status,
    authorUserId: user?.userId || user?.id || user?.sub || "local-user",
    authorName: user?.name || user?.email || "Staff Member",
    authorRole: role || "ADMIN",
    publishedAt: status === "PUBLISHED" ? now : null,
    createdAt: now,
    updatedAt: now
  };

  const items = getLocalAnnouncements(tenantId, tenantName);
  saveLocalAnnouncements(tenantId, [record, ...items]);

  if (status === "PUBLISHED") {
    pushLocalNotificationForAnnouncement(tenantId, tenantName, record);
  }

  return { success: true, source: "fallback", data: record };
}

export async function updateAnnouncement({ tenantId, tenantName, id, payload }) {
  const res = await ApiClient.updateAnnouncement(id, payload);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      emitEvent(ANNOUNCEMENTS_CHANGED_EVENT, { tenantId });
      return { success: true, source: "api", data: res.data };
    }
    return { success: false, source: "api", error: res.error || "Failed to update announcement" };
  }

  const items = getLocalAnnouncements(tenantId, tenantName);
  let updated = null;
  const next = items.map((item) => {
    if (item.id !== id) return item;
    updated = {
      ...item,
      ...payload,
      updatedAt: new Date().toISOString()
    };
    return updated;
  });

  if (!updated) {
    return { success: false, source: "fallback", error: "Announcement not found" };
  }

  saveLocalAnnouncements(tenantId, next);
  return { success: true, source: "fallback", data: updated };
}

export async function publishAnnouncement({ tenantId, tenantName, id }) {
  const res = await ApiClient.publishAnnouncement(id);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      emitEvent(ANNOUNCEMENTS_CHANGED_EVENT, { tenantId });
      emitEvent(NOTIFICATIONS_CHANGED_EVENT, { tenantId });
      return { success: true, source: "api", data: res.data };
    }
    return { success: false, source: "api", error: res.error || "Failed to publish announcement" };
  }

  const items = getLocalAnnouncements(tenantId, tenantName);
  const now = new Date().toISOString();
  let published = null;
  const next = items.map((item) => {
    if (item.id !== id) return item;
    published = {
      ...item,
      status: "PUBLISHED",
      publishedAt: item.publishedAt || now,
      updatedAt: now
    };
    return published;
  });

  if (!published) {
    return { success: false, source: "fallback", error: "Announcement not found" };
  }

  saveLocalAnnouncements(tenantId, next);
  pushLocalNotificationForAnnouncement(tenantId, tenantName, published);
  return { success: true, source: "fallback", data: published };
}

export async function deleteAnnouncement({ tenantId, tenantName, id }) {
  const res = await ApiClient.deleteAnnouncement(id);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      emitEvent(ANNOUNCEMENTS_CHANGED_EVENT, { tenantId });
      return { success: true, source: "api" };
    }
    return { success: false, source: "api", error: res.error || "Failed to delete announcement" };
  }

  const items = getLocalAnnouncements(tenantId, tenantName);
  const next = items.filter((item) => item.id !== id);
  saveLocalAnnouncements(tenantId, next);
  return { success: true, source: "fallback" };
}

export async function listNotifications({ tenantId, tenantName, filters = {} }) {
  const res = await ApiClient.getNotifications(filters);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      return {
        success: true,
        source: "api",
        data: Array.isArray(res.data) ? res.data : []
      };
    }
    return { success: false, source: "api", error: res.error || "Failed to load notifications", data: [] };
  }

  let items = getLocalNotifications(tenantId, tenantName);
  if (filters.unreadOnly) {
    items = items.filter((n) => !n.readAt);
  }
  items = [...items].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return {
    success: true,
    source: "fallback",
    data: filters.limit ? items.slice(0, filters.limit) : items
  };
}

export async function getUnreadCount({ tenantId, tenantName }) {
  const res = await ApiClient.getUnreadNotificationCount();
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      const count = typeof res.count === "number" ? res.count : (res.data?.count ?? 0);
      return { success: true, source: "api", count };
    }
    return { success: false, source: "api", count: 0 };
  }

  const items = getLocalNotifications(tenantId, tenantName);
  return {
    success: true,
    source: "fallback",
    count: items.filter((n) => !n.readAt).length
  };
}

export async function markNotificationAsRead({ tenantId, tenantName, id }) {
  const res = await ApiClient.markNotificationRead(id);
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      emitEvent(NOTIFICATIONS_CHANGED_EVENT, { tenantId });
      return { success: true, source: "api" };
    }
    return { success: false, source: "api", error: res.error || "Failed to mark notification read" };
  }

  const items = getLocalNotifications(tenantId, tenantName);
  const now = new Date().toISOString();
  const next = items.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: now } : n));
  saveLocalNotifications(tenantId, next);
  return { success: true, source: "fallback" };
}

export async function markAllNotificationsAsRead({ tenantId, tenantName }) {
  const res = await ApiClient.markAllNotificationsRead();
  if (!shouldUseMockFallback(res)) {
    if (res.success) {
      emitEvent(NOTIFICATIONS_CHANGED_EVENT, { tenantId });
      return { success: true, source: "api" };
    }
    return { success: false, source: "api", error: res.error || "Failed to mark all notifications read" };
  }

  const items = getLocalNotifications(tenantId, tenantName);
  const now = new Date().toISOString();
  const next = items.map((n) => (n.readAt ? n : { ...n, readAt: now }));
  saveLocalNotifications(tenantId, next);
  return { success: true, source: "fallback" };
}
