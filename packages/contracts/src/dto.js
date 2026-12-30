class CreateUserDto {
  constructor(email, password, role = 'STUDENT') {
    this.email = typeof email === 'string' ? email.trim().toLowerCase() : '';
    this.password = password;
    this.role = role;
  }

  static validate(input) {
    const dto = new CreateUserDto(input?.email, input?.password, input?.role);
    if (!dto.email || !dto.email.includes('@')) {
      throw new Error('A valid email address is required.');
    }
    if (typeof dto.password !== 'string' || dto.password.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    return dto;
  }
}

class UserResponseDto {
  constructor({ id, email, name, role, status, isVerified }) {
    this.id = id;
    this.email = email;
    this.name = name || null;
    this.role = role || null;
    this.status = status || 'ACTIVE';
    this.isVerified = Boolean(isVerified);
  }

  static fromDomain(user) {
    if (!user) return null;
    return new UserResponseDto({
      id: user.id,
      email: typeof user.email === 'object' ? user.email?.value : user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      isVerified: Boolean(user.emailVerifiedAt || user.isVerified)
    });
  }
}

module.exports = {
  CreateUserDto,
  UserResponseDto
};
