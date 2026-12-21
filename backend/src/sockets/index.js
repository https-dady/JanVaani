import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { ROLES } from '../config/constants.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AuthorityProfile, User } from '../models/index.js';
import { attachSocketIO } from '../services/notificationService.js';

export function initSocketIO(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.corsOrigins,
      credentials: true
    },
    transports: ['websocket', 'polling']
  });

  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');
      if (!token) return next(new Error('Unauthorized'));

      const decoded = jwt.verify(token, env.jwtAccessSecret);
      const user = await User.findById(decoded.sub).select('role status tokenVersion').lean();
      if (!user || user.status !== 'ACTIVE' || (user.tokenVersion ?? 0) !== (decoded.tv ?? 0)) {
        return next(new Error('Unauthorized'));
      }

      let authorityProfile = null;
      if (user.role === ROLES.AUTHORITY) {
        authorityProfile = await AuthorityProfile.findOne({ userId: user._id, isActive: true }).lean();
      }

      socket.user = {
        id: String(user._id),
        role: user.role,
        authorityProfile
      };
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { id, role, authorityProfile } = socket.user;
    socket.join(`user:${id}`);

    if (role === ROLES.SUPER_ADMIN) {
      socket.join('jurisdiction:super_admin');
    } else if (role === ROLES.AUTHORITY && authorityProfile) {
      if (authorityProfile.wardId) socket.join(`jurisdiction:ward:${String(authorityProfile.wardId)}`);
      if (authorityProfile.blockId) socket.join(`jurisdiction:block:${String(authorityProfile.blockId)}`);
      if (authorityProfile.nagarPalikaId) socket.join(`jurisdiction:np:${String(authorityProfile.nagarPalikaId)}`);
    }

    socket.on('issue:subscribe', (issueId) => {
      if (typeof issueId === 'string' && /^[a-f\d]{24}$/i.test(issueId)) {
        socket.join(`issue:${issueId}`);
      }
    });

    socket.on('issue:unsubscribe', (issueId) => {
      if (typeof issueId === 'string') {
        socket.leave(`issue:${issueId}`);
      }
    });
  });

  attachSocketIO(io);
  logger.info('Socket.IO server initialized');
  return io;
}
