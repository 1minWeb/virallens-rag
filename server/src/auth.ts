import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { userRepo } from './repos';

const BCRYPT_COST = 12;
const COOKIE = 'vl_token';
// A fixed dummy hash so login runs bcrypt even for unknown emails (constant-ish
// time → no account-enumeration timing oracle). Reviewer-flagged.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_COST);

export interface AuthedRequest extends Request {
  userId?: string;
}

function setAuthCookie(res: Response, userId: string): void {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure, // true only behind HTTPS (see config note)
    sameSite: 'lax', // primary CSRF defense for cookie auth
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = req.cookies?.[COOKIE];
  if (!token) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    req.userId = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired' });
  }
}

export const authRouter = Router();

function publicUser(u: { id: string; email: string }) {
  return { id: u.id, email: u.email };
}

authRouter.post('/signup', async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }
  if (userRepo.findByEmail(email)) {
    // Signup necessarily reveals that an email is taken (the user must know to sign in
    // instead) — a standard UX tradeoff. The anti-enumeration guarantee lives on the
    // LOGIN path (constant-time, identical response whether or not the email exists).
    return res.status(409).json({ error: 'That email is already registered.' });
  }
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  const user = userRepo.create(email, hash);
  setAuthCookie(res, user.id);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const user = userRepo.findByEmail(email);
  // Always run a compare (dummy hash if no user) so timing doesn't reveal existence.
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  setAuthCookie(res, user.id);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (_req: Request, res: Response) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = userRepo.findById(req.userId!);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  res.json({ user: publicUser(user) });
});
