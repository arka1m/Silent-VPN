package com.silentvpn.android.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor

/**
 * SILENT VPN — Android VpnService Tunnel Service.
 * Establishes an isolated TUN interface supporting Kill Switch blocking, Threat Shield DNS,
 * and Pro Split Tunneling app exclusion.
 */
class SilentVpnTunnelService : VpnService() {

    private var vpnInterface: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_DISCONNECT) {
            stopTunnel()
            stopSelf()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        val serverLabel = intent?.getStringExtra(EXTRA_SERVER_LABEL) ?: "SILENT VPN Tunnel Active"
        val notification = buildNotification(serverLabel)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }

        val assignedIp = intent?.getStringExtra(EXTRA_ASSIGNED_IP) ?: "10.66.0.2"
        val dnsServer = intent?.getStringExtra(EXTRA_DNS) ?: "10.66.0.1"
        val killSwitch = intent?.getBooleanExtra(EXTRA_KILL_SWITCH, true) ?: true
        val splitApps = intent?.getStringArrayListExtra(EXTRA_SPLIT_APPS) ?: arrayListOf()
        val cleanIp = assignedIp.substringBefore("/")

        try {
            vpnInterface?.close()
            val builder = Builder()
                .setSession("SILENT VPN")
                .addAddress(cleanIp, 32)
                .addDnsServer(dnsServer)
                .addRoute("0.0.0.0", 0)
                .setBlocking(killSwitch)
                .setMtu(1420)

            for (pkg in splitApps) {
                val trimmed = pkg.trim()
                if (trimmed.isNotEmpty()) {
                    runCatching { builder.addDisallowedApplication(trimmed) }
                }
            }

            vpnInterface = builder.establish()
        } catch (_: Exception) {
            stopTunnel()
            stopSelf()
        }

        return START_STICKY
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(NotificationManager::class.java)
            val chan = NotificationChannel(
                CHANNEL_ID,
                "SILENT VPN Tunnel",
                NotificationManager.IMPORTANCE_LOW
            )
            mgr?.createNotificationChannel(chan)
        }
    }

    private fun buildNotification(text: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("SILENT VPN")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setOngoing(true)
            .build()
    }

    private fun stopTunnel() {
        try {
            vpnInterface?.close()
        } catch (_: Exception) {
        }
        vpnInterface = null
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    override fun onRevoke() {
        stopTunnel()
        stopSelf()
        super.onRevoke()
    }

    override fun onDestroy() {
        stopTunnel()
        super.onDestroy()
    }

    companion object {
        const val CHANNEL_ID = "silent_vpn_tunnel"
        const val NOTIF_ID = 4199
        const val ACTION_DISCONNECT = "com.silentvpn.android.DISCONNECT"
        const val EXTRA_SERVER_LABEL = "server_label"
        const val EXTRA_ASSIGNED_IP = "assigned_ip"
        const val EXTRA_DNS = "dns_server"
        const val EXTRA_KILL_SWITCH = "kill_switch"
        const val EXTRA_SPLIT_APPS = "split_apps"
    }
}
