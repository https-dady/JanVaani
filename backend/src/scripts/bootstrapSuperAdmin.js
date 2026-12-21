import bcrypt from 'bcryptjs';
import { ROLES } from '../config/constants.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { PrivateIdentity, User } from '../models/index.js';
import { normalizeMobileNumber } from '../utils/geo.js';

export async function bootstrapSuperAdmin() {
  const mobileNumber = normalizeMobileNumber(env.seedSuperAdminMobile);
  const existing = await User.findOne({ role: ROLES.SUPER_ADMIN }).lean();
  if (existing) return existing;

  const passwordHash = await bcrypt.hash(env.seedSuperAdminPassword, 12);
  const user = await User.create({
    mobileNumber,
    email: 'superadmin@janvaani.gov.in',
    passwordHash,
    role: ROLES.SUPER_ADMIN,
    isVerified: true,
    status: 'ACTIVE'
  });

  await PrivateIdentity.create({
    userId: user._id,
    fullName: env.seedSuperAdminName,
    mobileNumber,
    email: 'superadmin@janvaani.gov.in',
    verifiedChannel: 'ADMIN_PROVISIONED',
    verifiedAt: new Date()
  });

  logger.info('Bootstrapped initial Super Admin account', { mobileNumber });
  return user;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  import('../config/db.js').then(async ({ connectDB, disconnectDB }) => {
    await connectDB();
    await bootstrapSuperAdmin();
    await disconnectDB();
    process.exit(0);
  });
}
