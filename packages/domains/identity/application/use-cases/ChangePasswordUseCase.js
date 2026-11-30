const { Result } = require('../../core');

class ChangePasswordUseCase {
  constructor({ userRepository, passwordHasher, userSessionRepository, transaction }) {
    this.userRepository = userRepository;
    this.passwordHasher = passwordHasher;
    this.userSessionRepository = userSessionRepository;
    this.transaction = transaction;
  }

  async execute({ userId, currentPassword, newPassword }) {
    if (!userId) {
      return Result.fail('User ID is required.');
    }
    if (!currentPassword) {
      return Result.fail('Current password is required.');
    }
    if (!newPassword || newPassword.length < 8) {
      return Result.fail('New password must be at least 8 characters long.');
    }

    const user = await this.userRepository.findById(userId);
    if (user?.status !== 'ACTIVE') {
      return Result.fail('User not found.');
    }

    const isMatch = await this.passwordHasher.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return Result.fail('Current password is incorrect.');
    }

    const oldHash = user.passwordHash;
    const newHash = await this.passwordHasher.hash(newPassword);
    const updateResult = user.updatePassword(newHash);
    if (updateResult.isFailure) {
      return Result.fail(updateResult.error);
    }

    const save = async () => {
      if (this.userRepository.replacePassword) {
        const updated = await this.userRepository.replacePassword(userId, oldHash, newHash);
        if (!updated) return false;
      } else {
        await this.userRepository.save(user);
      }
      await this.userSessionRepository?.revokeAllForUser(userId);
      return true;
    };
    const saved = this.transaction ? await this.transaction(save) : await save();
    if (!saved) return Result.fail('Password changed during the request. Please sign in again.');

    return Result.ok({
      id: user.id,
      updatedAt: user.updatedAt
    });
  }
}

module.exports = { ChangePasswordUseCase };
