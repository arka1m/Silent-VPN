package com.silentvpn.android.vpn

import android.content.Intent
import android.net.VpnService

/**
 * SILENT VPN — Android VpnService Integration Blueprint
 *
 * Uses Android's VpnService alongside WireGuard's GoBackend (`com.wireguard.android:tunnel`)
 * so all device traffic (except optional split-tunnel disallowed apps) traverses wg0,
 * with OS-level lockdown / Always-On VPN acting as the Kill Switch.
 */
class SilentVpnTunnelService : VpnService() {

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Real tunnel startup pairs local Android Keystore Curve25519 keys with
        // the FastAPI /api/v1/devices/{id}/config payload via WireGuard GoBackend.
        return START_STICKY
    }

    override fun onRevoke() {
        stopSelf()
        super.onRevoke()
    }
}
