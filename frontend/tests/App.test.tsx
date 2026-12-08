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
      ['/forgot-password', /Reset Account Password/i],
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
});
