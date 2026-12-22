import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { generateWireGuardKeyPair } from '../src/utils/wireguardKeys';

function renderAtRoute(route: string) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AppRoutes />
    </MemoryRouter>
  );
}

afterEach(() => {
  sessionStorage.clear();
  try {
    localStorage?.clear?.();
  } catch {
    // ignore storage mock errors
  }
  vi.unstubAllGlobals();
});

describe('SILENT VPN Frontend', () => {
  it('renders the home page with SILENT VPN branding, tagline, custom logo, and hero artwork', () => {
    renderAtRoute('/');
    expect(screen.getByRole('heading', { name: /Stay Private/i })).toBeInTheDocument();
    expect(screen.getAllByLabelText('SILENT VPN Shield Logo').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Stay Private\. Stay Silent\./i).length).toBeGreaterThan(0);
    expect(screen.getByAltText(/cryptographic obsidian shield/i)).toBeInTheDocument();
    expect(screen.getByAltText(/Encrypted multi-device mesh/i)).toBeInTheDocument();
  });

  it('shows all 5 planned launch locations strictly as Planned (not active)', () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    renderAtRoute('/locations');
    for (const country of ['India', 'Singapore', 'Germany', 'United States', 'United Kingdom']) {
      expect(screen.getAllByText(new RegExp(country, 'i')).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText('Planned').length).toBeGreaterThanOrEqual(5);
  });

  it('never simulates a VPN connection on the dashboard', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Connection refused')));

    renderAtRoute('/dashboard');
    expect(screen.getByText(/Real In-App Tunnel Policy/i)).toBeInTheDocument();
    expect(await screen.findByText('UNREACHABLE')).toBeInTheDocument();
    const connectBtn = screen.getByRole('button', { name: /Locked/i });
    expect(connectBtn).toBeDisabled();
    expect(screen.getByText('Tunnel Inactive')).toBeInTheDocument();
    expect(screen.getByText('00:00:00')).toBeInTheDocument();
  });

  it('submits registration payload to backend auth endpoint and reports backend error honestly if offline', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Backend offline')));
    const user = userEvent.setup();
    renderAtRoute('/register');

    await user.type(screen.getByLabelText(/Account Name/i), 'Test Engineer');
    await user.type(screen.getByLabelText(/Email Address/i), 'engineer@silentvpn.local');
    await user.type(screen.getByLabelText(/^Master Password/i), 'StrongPass!2026');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'StrongPass!2026');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    expect(await screen.findByText(/Backend offline/i)).toBeInTheDocument();
  });

  it('validates registration fields (mismatch, invalid email, short password, terms) and redirects to login on success', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (target.endsWith('/auth/register')) {
        if (body.email === 'duplicate@silentvpn.local') {
          return new Response(JSON.stringify({ detail: 'An account with this email already exists.' }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            access_token: 'reg-jwt',
            refresh_token: 'reg-refresh',
            expires_in: 1800,
            user: {
              id: 42,
              full_name: body.full_name,
              email: body.email,
              role: 'user',
              plan_tier: 'free',
              is_active: true,
              created_at: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (target.endsWith('/auth/login')) {
        return new Response(
          JSON.stringify({
            access_token: 'login-jwt',
            refresh_token: 'login-refresh',
            expires_in: 1800,
            user: {
              id: 42,
              full_name: 'New Alias',
              email: body.email,
              role: 'user',
              plan_tier: 'free',
              is_active: true,
              created_at: new Date().toISOString(),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderAtRoute('/register');

    // Invalid email check
    await user.type(screen.getByLabelText(/Account Name/i), 'New Alias');
    await user.type(screen.getByLabelText(/Email Address/i), 'not-an-email');
    await user.type(screen.getByLabelText(/^Master Password/i), 'StrongPass!2026');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'StrongPass!2026');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/valid email/i);

    // Mismatched password check & show/hide toggle
    await user.clear(screen.getByLabelText(/Email Address/i));
    await user.type(screen.getByLabelText(/Email Address/i), 'newuser@silentvpn.local');
    await user.clear(screen.getByLabelText(/Confirm Password/i));
    await user.type(screen.getByLabelText(/Confirm Password/i), 'DifferentPass!2026');
    await user.click(screen.getByRole('button', { name: /Show master entry/i }));
    expect(screen.getByLabelText(/^Master Password/i)).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Passwords do not match/i);

    // Unchecked Terms check
    await user.clear(screen.getByLabelText(/Confirm Password/i));
    await user.type(screen.getByLabelText(/Confirm Password/i), 'StrongPass!2026');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Terms & Conditions/i);

    // Valid submit -> success message & redirect to Login with prefilled email
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Account created successfully/i);

    await user.click(screen.getByRole('button', { name: /Continue to Login/i }));
    expect(await screen.findByRole('heading', { name: /Sign In to SILENT VPN/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email Address/i)).toHaveValue('newuser@silentvpn.local');
  });

  it('generates valid 44-character Base64 Curve25519 WireGuard keys locally', () => {
    const kp1 = generateWireGuardKeyPair();
    const kp2 = generateWireGuardKeyPair();
    expect(kp1.privateKey).toHaveLength(44);
    expect(kp1.publicKey).toHaveLength(44);
    expect(kp1.publicKey).not.toEqual(kp2.publicKey);
  });

  it('renders all remaining required pages cleanly', () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    const routes: Array<[string, RegExp]> = [
      ['/about', /Built on Verifiable Cryptography/i],
      ['/features', /Security Features & Protocol Architecture/i],
      ['/pricing', /Simple, Transparent Privacy Plans/i],
      ['/download', /Download SILENT VPN/i],
      ['/login', /Sign In to SILENT VPN/i],
      ['/forgot-password', /^Forgot Password$/i],
      ['/reset-password', /^Forgot Password$/i],
      ['/dashboard/security', /Security.*Anti-Leak Controls/i],
      ['/dashboard/devices', /Connected Devices & Stealth Transport Keys/i],
      ['/dashboard/subscription', /Subscription & Plan Management/i],
      ['/contact', /Support & Engineering Inquiries/i],
      ['/privacy', /SILENT VPN Privacy Policy/i],
      ['/terms', /Terms and Conditions/i],
      ['/admin', /SILENT VPN Admin Console/i],
    ];

    for (const [route, headingRegex] of routes) {
      const { unmount } = renderAtRoute(route);
      expect(screen.getByRole('heading', { name: headingRegex })).toBeInTheDocument();
      unmount();
    }
  });

  it('exposes native Windows, macOS, Linux, Android apps and portable CLI downloads on /download', () => {
    renderAtRoute('/download');
    expect(screen.getByRole('link', { name: /Download Windows App/i })).toHaveAttribute(
      'href',
      'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Windows.exe'
    );
    expect(screen.getByRole('link', { name: /Download macOS App/i })).toHaveAttribute(
      'href',
      'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-macOS.dmg'
    );
    expect(screen.getByRole('link', { name: /Download Linux App/i })).toHaveAttribute(
      'href',
      'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Linux.AppImage'
    );
    expect(screen.getByRole('link', { name: /Portable Windows CLI/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/downloads/silent-vpn-windows.zip')
    );
    expect(screen.getByRole('link', { name: /Portable macOS CLI/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/downloads/silent-vpn-mac.zip')
    );
    expect(screen.getByRole('link', { name: /Portable Linux CLI/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/downloads/silent-vpn-linux.zip')
    );
    expect(screen.getByRole('link', { name: /Download Android Guide/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/downloads/silent-vpn-android.zip')
    );
    expect(screen.getByRole('link', { name: /All Platforms Bundle/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/downloads/silent-vpn-all.zip')
    );
    expect(screen.getByRole('link', { name: /1-Tap Android Connect/i })).toHaveAttribute(
      'href',
      '/dashboard/devices?quick=android'
    );
    expect(screen.getByRole('link', { name: /Download Android App/i })).toHaveAttribute(
      'href',
      'https://github.com/arka1m/Silent-VPN/releases/download/android-latest/silent-vpn-android.apk'
    );
  });

  it('auto-refreshes expired access token once on 401 without refresh loops', async () => {
    const { setAuthTokenHandlers, fetchMyDevices } = await import('../src/services/apiClient');
    let calls = 0;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      calls += 1;
      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader === 'Bearer expired-jwt') {
        return new Response(JSON.stringify({ detail: 'Invalid or expired access token.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const refresher = vi.fn(async () => 'fresh-jwt');
    setAuthTokenHandlers({ refreshAccessToken: refresher });
    const res = await fetchMyDevices('expired-jwt');
    expect(res).toEqual([]);
    expect(refresher).toHaveBeenCalledTimes(1);
    expect(calls).toBe(2);

    // Must never loop infinitely if the refreshed token also returns 401
    const always401 = vi.fn(async () =>
      new Response(JSON.stringify({ detail: 'Invalid or expired access token.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', always401);
    const onFail = vi.fn();
    setAuthTokenHandlers({ refreshAccessToken: vi.fn(async () => 'still-bad'), onAuthFailure: onFail });
    await expect(fetchMyDevices('bad-jwt')).rejects.toThrow(/Invalid or expired access token/i);
    expect(always401).toHaveBeenCalledTimes(2);
    setAuthTokenHandlers(null);
  });

  it('completes 6-digit email OTP verification and password reset flow without recovery keys', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (target.endsWith('/auth/forgot-password')) {
        return new Response(
          JSON.stringify({
            message: 'If an account exists for that email address, a 6-digit verification OTP has been sent.',
            cooldown_seconds: 60,
            expires_in_seconds: 300,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (target.endsWith('/auth/verify-reset-otp')) {
        if (body.otp !== '482910') {
          return new Response(
            JSON.stringify({ detail: 'Invalid verification OTP.' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            verified: true,
            reset_token: 'verified-otp-session-token-0123456789',
            expires_in_seconds: 300,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (target.endsWith('/auth/reset-password')) {
        expect(body.reset_token).toBe('verified-otp-session-token-0123456789');
        return new Response(JSON.stringify({ status: 'password_updated' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ detail: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    // 1. Enter email & send OTP (no Recovery Keys ever shown)
    renderAtRoute('/forgot-password');
    expect(screen.queryByText(/Recovery Token/i)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Registered Email Address/i), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: /Send Verification OTP/i }));

    // 2. Verify OTP screen rejects invalid OTP and displays resend cooldown
    expect(await screen.findByRole('heading', { name: /Verify Email OTP/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend OTP in \d+s/i })).toBeDisabled();

    await user.type(screen.getByLabelText(/6-Digit Verification OTP/i), '000000');
    await user.click(screen.getByRole('button', { name: /^Verify OTP$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Invalid verification OTP/i);

    await user.clear(screen.getByLabelText(/6-Digit Verification OTP/i));
    await user.type(screen.getByLabelText(/6-Digit Verification OTP/i), '482910');
    await user.click(screen.getByRole('button', { name: /^Verify OTP$/i }));

    // 3. New Password screen shows strength meter, show/hide toggle, and validates mismatch
    expect(await screen.findByRole('heading', { name: /Create New Password/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Password strength meter/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^New Password$/i), 'Str0ng!Pass');
    await user.type(screen.getByLabelText(/^Confirm New Password$/i), 'Mismatch!99');
    await user.click(screen.getByRole('button', { name: /Update Password/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not match/i);

    await user.click(screen.getByRole('button', { name: /Show new password/i }));
    expect(screen.getByLabelText(/^New Password$/i)).toHaveAttribute('type', 'text');

    await user.clear(screen.getByLabelText(/^Confirm New Password$/i));
    await user.type(screen.getByLabelText(/^Confirm New Password$/i), 'Str0ng!Pass');
    await user.click(screen.getByRole('button', { name: /Update Password/i }));

    // 4. Done screen redirects/continues to login cleanly
    expect(await screen.findByRole('heading', { name: /Password Reset Successful/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue to Login/i })).toBeInTheDocument();
  });
});
