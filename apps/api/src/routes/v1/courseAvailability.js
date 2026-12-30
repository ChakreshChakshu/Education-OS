function isPublishedPublicCourse(course) {
  return course?.visibility === 'PUBLIC' && ['PUBLISHED', 'ACTIVE'].includes(course.status);
}

async function requireFreePublicCourse(container, reply, course, tenant) {
  if (course && !tenant) {
    tenant = await container.resolve('TenantRepository').findById(course.tenantId);
  }
  if (!isPublishedPublicCourse(course) || tenant?.id !== course.tenantId || tenant?.status !== 'ACTIVE') {
    reply.code(404).send({ success: false, error: 'Course not found.' });
    return false;
  }
  if (course.priceCents !== 0) {
    reply.code(403).send({ success: false, error: 'Paid checkout is currently unavailable.' });
    return false;
  }
  return true;
}

module.exports = { isPublishedPublicCourse, requireFreePublicCourse };
