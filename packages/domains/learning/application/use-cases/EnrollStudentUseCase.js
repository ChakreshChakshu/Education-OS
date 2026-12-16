const { randomBytes } = require('node:crypto');
const { STUDENT_ACTIVATION_TYPE, activationPasswordHash } = require('../studentActivation');
const { Result } = require('../../core');
const { Enrollment } = require('../../domain');

class EnrollStudentUseCase {
  constructor({ enrollmentRepository, userRepository, roleAssignmentRepository, tokenService } = {}) {
    this.enrollmentRepository = enrollmentRepository;
    this.userRepository = userRepository;
    this.roleAssignmentRepository = roleAssignmentRepository;
    this.tokenService = tokenService;
  }

  async execute(request) {
    const { tenantId, studentUserId, studentEmail, studentName, courseId, batchId, newStudentOnly = false, idempotent = false } = request;

    if (!tenantId) {
      return Result.fail('Tenant ID is required.');
    }
    if (!courseId) {
      return Result.fail('Course ID is required.');
    }

    let resolvedStudentId = studentUserId;
    let activationNonce = null;
    let resolvedEmail = null;

    if (studentUserId && studentEmail && this.userRepository) {
      const user = await this.userRepository.findById(studentUserId);
      resolvedEmail = user?.email?.value || user?.email || null;
    } else if (studentEmail && this.userRepository) {
      const existingUser = await this.userRepository.findByEmail(studentEmail);
      if (existingUser) {
        if (newStudentOnly) return Result.ok(null);
        resolvedStudentId = existingUser.id;
        resolvedEmail = existingUser.email?.value || existingUser.email;
      } else if (typeof this.tokenService?.generateToken === 'function' && typeof this.userRepository.createStudentUser === 'function') {
        const nonce = randomBytes(32).toString('hex');
        const newUser = await this.userRepository.createStudentUser({
          email: studentEmail,
          name: studentName || studentEmail.split('@')[0],
          passwordHash: activationPasswordHash(nonce)
        });
        if (newUser) {
          activationNonce = nonce;
          resolvedStudentId = newUser.id;
          resolvedEmail = newUser.email;
        } else {
          if (newStudentOnly) return Result.ok(null);
          const concurrentUser = await this.userRepository.findByEmail(studentEmail);
          resolvedStudentId = concurrentUser?.id;
          resolvedEmail = concurrentUser?.email?.value || concurrentUser?.email;
        }
      }
    }

    if (!resolvedStudentId) {
      return Result.fail('Student identifier or valid email is required.');
    }

    const selfService = newStudentOnly || idempotent;
    const existing = selfService ? null : await this.enrollmentRepository.findByStudentAndCourse(resolvedStudentId, courseId);
    if (existing?.status === 'ACTIVE') {
      return Result.fail('Student is already actively enrolled in this course.');
    }

    // Generate activation token if tokenService provided
    let activationToken = null;
    if (activationNonce) {
      activationToken = this.tokenService.generateToken(
        {
          userId: resolvedStudentId,
          tenantId,
          email: resolvedEmail,
          type: STUDENT_ACTIVATION_TYPE,
          nonce: activationNonce
        },
        { expiresIn: '7d' }
      );
    }

    let enrollment;
    if (existing) {
      existing.reactivate();
      if (batchId) existing.assignBatch(batchId);
      enrollment = existing;
    } else {
      const enrollmentResult = Enrollment.create({
        tenantId,
        studentUserId: resolvedStudentId,
        courseId,
        batchId: batchId || null,
        status: 'ACTIVE',
        progressPercentage: 0
      });
      if (enrollmentResult.isFailure) {
        return Result.fail(enrollmentResult.error);
      }
      enrollment = enrollmentResult.getValue();
    }

    if (!selfService) {
      await this.assignStudentRole(resolvedStudentId, tenantId);
    }
    const saved = selfService
      ? await this.enrollmentRepository.createFreeEnrollment(enrollment)
      : await this.enrollmentRepository.save(enrollment);
    if (!saved) return Result.fail('Free enrollment is unavailable for this course.');
    if (selfService && saved.status !== 'ACTIVE') {
      return Result.fail('Contact the institution to change your existing enrollment.');
    }
    if (selfService) await this.assignStudentRole(resolvedStudentId, tenantId);
    saved.activationToken = activationToken;
    saved.student = { id: resolvedStudentId, email: resolvedEmail, name: studentName };
    return Result.ok(saved);
  }

  async assignStudentRole(userId, tenantId) {
    if (typeof this.roleAssignmentRepository?.assignRole === 'function') {
      await this.roleAssignmentRepository.assignRole({ userId, tenantId, roleName: 'STUDENT' });
    }
  }
}

module.exports = { EnrollStudentUseCase };
