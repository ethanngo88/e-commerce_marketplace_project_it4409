import {
  FAILED_LOGIN_WINDOW_MS,
  LoginAttemptsService,
  MAX_FAILED_LOGINS,
} from './login-attempts.service';

describe('LoginAttemptsService', () => {
  const fail = (service: LoginAttemptsService, times: number) => {
    for (let i = 0; i < times; i++) service.begin('an@example.com');
  };

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-20T00:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  it('should make the account wait after too many wrong passwords, then let it try again', () => {
    const service = new LoginAttemptsService();
    fail(service, MAX_FAILED_LOGINS);

    expect(() => service.begin('an@example.com')).toThrow(
      'thử lại sau 15 phút',
    );
    expect(() => service.begin('binh@example.com')).not.toThrow();

    jest.advanceTimersByTime(FAILED_LOGIN_WINDOW_MS);
    expect(() => service.begin('an@example.com')).not.toThrow();
  });

  it('should start over after a successful login', () => {
    const service = new LoginAttemptsService();
    fail(service, MAX_FAILED_LOGINS);
    service.succeed('an@example.com');

    expect(() => fail(service, MAX_FAILED_LOGINS)).not.toThrow();
  });
});
