export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}
export const bad = (message: string, fields?: Record<string, string>) => new ApiError(422, 'invalid', message, fields);
export const denied = (message = 'You do not have permission to do this') => new ApiError(403, 'forbidden', message);
export const missing = (what = 'Record') => new ApiError(404, 'not_found', `${what} was not found`);
export const conflict = (message: string, code = 'conflict') => new ApiError(409, code, message);
export const signIn = (message = 'Sign in to continue') => new ApiError(401, 'unauthenticated', message);

/** Turns database refusals into messages a person can act on. */
export function fromDatabase(e: any): ApiError | undefined {
  if (!e?.code || typeof e.code !== 'string') return;
  if (e.code.startsWith('BS'))
    return conflict(e.message, { BS004: 'period_closed', BS005: 'attendance_approved' }[e.code as string] ?? 'rule');
  if (e.code === '23505')
    return conflict(
      /client_id/.test(e.constraint) ? 'This was already received' : 'A record with the same number or name already exists',
      'duplicate',
    );
  if (e.code === '23503')
    return e.table && /delete/.test(e.message)
      ? conflict('Other records use this one, so it cannot be deleted', 'in_use')
      : bad('A linked record does not exist');
  if (e.code === '23514')
    return /stock_balances_on_hand/.test(e.constraint)
      ? conflict('There is not enough stock in this store', 'not_enough_stock')
      : bad(`A value is outside the allowed range (${e.constraint})`);
  if (e.code === '23502') return bad(`${e.column} is required`);
  if (e.code === '42501') return denied();
  if (['22P02', '22007', '22008', '22003'].includes(e.code)) return bad('A value has the wrong format');
  if (['40001', '40P01', '55P03'].includes(e.code)) return conflict('Someone else changed this at the same moment. Try again.', 'busy');
}
