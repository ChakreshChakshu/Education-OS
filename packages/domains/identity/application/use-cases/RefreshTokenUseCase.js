const crypto = require('crypto');
const { Result } = require('../../core');

class RefreshTokenUseCase {
  constructor({ userSessionRepository, userRepository, tokenService }) {
    this.userSessionRepository = userSessionRepository;
    this.userRepository = userRepository;
    this.tokenService = tokenService;
  }

  async execute({ refreshToken, deviceName, ipAddress, userAgent }) {
    if (!refreshToken) {
      return Result.fail('Refresh token is required.');
    }

    const incomingHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const session = await this.userSessionRepository.findActiveByRefreshTokenHash(incomingHash);
    if (!session) {
      if (typeof this.userSessionRepository.findByRefreshTokenHash === 'function') {
        const prior = await this.userSessionRepository.findByRefreshTokenHash(incomingHash);
        if (prior?.revokedAt && typeof this.userSessionRepository.revokeAllForUser === 'function') {
          await this.userSessionRepository.revokeAllForUser(prior.userId);
        }
      }
      return Result.fail('Invalid or expired refresh token.');
    }

    const user = await this.userRepository.findById(session.userId);
    if (user?.status !== 'ACTIVE') {
      return Result.fail('Invalid or expired refresh token.');
    }

    const accessToken = this.tokenService.generateToken(
      { userId: user.id, email: user.email.value || user.email, name: user.name },
      { expiresIn: '15m' }
    );

    const newRawRefreshToken = crypto.randomBytes(40).toString('hex');
    const newHash = crypto.createHash('sha256').update(newRawRefreshToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const rotated = await this.userSessionRepository.rotate(session.id, {
      id: crypto.randomUUID(),
      userId: user.id,
      refreshTokenHash: newHash,
      deviceName: deviceName || session.deviceName,
      ipAddress: ipAddress || session.ipAddress,
      userAgent: userAgent || session.userAgent,
      expiresAt
    });

    if (!rotated) return Result.fail('Invalid or expired refresh token.');

    return Result.ok({
      token: accessToken,
      accessToken,
      refreshToken: newRawRefreshToken
    });
  }
}

module.exports = { RefreshTokenUseCase };
