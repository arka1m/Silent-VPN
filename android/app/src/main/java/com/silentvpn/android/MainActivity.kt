package com.silentvpn.android

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.silentvpn.android.vpn.SilentVpnTunnelService
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.bouncycastle.crypto.generators.X25519KeyPairGenerator
import org.bouncycastle.crypto.params.X25519KeyGenerationParameters
import org.bouncycastle.crypto.params.X25519PrivateKeyParameters
import org.bouncycastle.crypto.params.X25519PublicKeyParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.ConnectException
import java.net.UnknownHostException
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * SILENT VPN Android Client:
 * - Self-service first-user account registration ("Create Free Account") & Sign In
 * - Automatic Free / Pro / Admin feature gating synced directly from /users/me/subscription
 * - Multi-node region picker, Anti-DPI transport picker, Threat Shield DNS, Kill Switch,
 *   Pro Split Tunneling (app bypass), and 1-tap v2rayNG URI import.
 */
class MainActivity : AppCompatActivity() {

    data class ServerOption(
        val id: String?,
        val label: String,
        val tier: String,
        val status: String,
    )

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()
    private val executor = Executors.newSingleThreadExecutor()
    private val uiHandler = Handler(Looper.getMainLooper())

    private lateinit var authPanel: LinearLayout
    private lateinit var vpnPanel: LinearLayout
    private lateinit var btnModeRegister: Button
    private lateinit var btnModeLogin: Button
    private lateinit var inputFullName: EditText
    private lateinit var inputEmail: EditText
    private lateinit var inputPassword: EditText
    private lateinit var btnAuthSubmit: Button

    private lateinit var txtPlanBadge: TextView
    private lateinit var txtAccountInfo: TextView
    private lateinit var btnRefreshAccount: Button
    private lateinit var btnLogout: Button

    private lateinit var txtTunnelState: TextView
    private lateinit var txtTimerIp: TextView
    private lateinit var btnConnect: Button
    private lateinit var btnOpenUri: Button

    private lateinit var spinnerServer: Spinner
    private lateinit var spinnerTransport: Spinner
    private lateinit var chkMalwareShield: CheckBox
    private lateinit var chkAdShield: CheckBox
    private lateinit var chkKillSwitch: CheckBox
    private lateinit var inputSplitApps: EditText
    private lateinit var btnAlwaysOnVpn: Button

    private lateinit var btnToggleApiSettings: Button
    private lateinit var apiSettingsBox: LinearLayout
    private lateinit var inputApiUrl: EditText
    private lateinit var txtStatus: TextView

    private var registerMode = true
    private var accessToken: String? = null
    private var userEmail: String = ""
    private var userRole: String = "user"
    private var userPlanTier: String = "free"
    private var maxDevices: Int = 1
    private var registeredDevices: Int = 0

    private var isConnected = false
    private var connectedAtMs = 0L
    private var assignedIpText = ""
    private var latestShareUri: String? = null

    private var serverOptions: List<ServerOption> = listOf(
        ServerOption(null, "Fastest Server (Auto-Select)", "free", "online")
    )
    private var pendingTunnelIntentExtras: Bundle? = null

    private val timerTick = object : Runnable {
        override fun run() {
            if (isConnected) {
                val secs = ((System.currentTimeMillis() - connectedAtMs) / 1000L).coerceAtLeast(0L)
                val h = secs / 3600
                val m = (secs % 3600) / 60
                val s = secs % 60
                txtTimerIp.text = "%02d:%02d:%02d · IP %s".format(h, m, s, assignedIpText)
                uiHandler.postDelayed(this, 1000L)
            }
        }
    }

    private val vpnPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                pendingTunnelIntentExtras?.let { startTunnelService(it) }
            } else {
                isConnected = false
                updateConnectionUi()
                txtStatus.text = "Android VPN permission declined."
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        bindViews()
        restoreSession()
        wireListeners()
        updateAuthModeUi()
        renderSessionUi()
        if (accessToken != null) {
            syncAccountAndServers()
        }
    }

    private fun bindViews() {
        authPanel = findViewById(R.id.authPanel)
        vpnPanel = findViewById(R.id.vpnPanel)
        btnModeRegister = findViewById(R.id.btnModeRegister)
        btnModeLogin = findViewById(R.id.btnModeLogin)
        inputFullName = findViewById(R.id.inputFullName)
        inputEmail = findViewById(R.id.inputEmail)
        inputPassword = findViewById(R.id.inputPassword)
        btnAuthSubmit = findViewById(R.id.btnAuthSubmit)

        txtPlanBadge = findViewById(R.id.txtPlanBadge)
        txtAccountInfo = findViewById(R.id.txtAccountInfo)
        btnRefreshAccount = findViewById(R.id.btnRefreshAccount)
        btnLogout = findViewById(R.id.btnLogout)

        txtTunnelState = findViewById(R.id.txtTunnelState)
        txtTimerIp = findViewById(R.id.txtTimerIp)
        btnConnect = findViewById(R.id.btnConnect)
        btnOpenUri = findViewById(R.id.btnOpenUri)

        spinnerServer = findViewById(R.id.spinnerServer)
        spinnerTransport = findViewById(R.id.spinnerTransport)
        chkMalwareShield = findViewById(R.id.chkMalwareShield)
        chkAdShield = findViewById(R.id.chkAdShield)
        chkKillSwitch = findViewById(R.id.chkKillSwitch)
        inputSplitApps = findViewById(R.id.inputSplitApps)
        btnAlwaysOnVpn = findViewById(R.id.btnAlwaysOnVpn)

        btnToggleApiSettings = findViewById(R.id.btnToggleApiSettings)
        apiSettingsBox = findViewById(R.id.apiSettingsBox)
        inputApiUrl = findViewById(R.id.inputApiUrl)
        txtStatus = findViewById(R.id.txtStatus)
    }

    private fun prefs() = getSharedPreferences("silent_vpn_prefs", MODE_PRIVATE)

    private fun restoreSession() {
        val p = prefs()
        val savedApi = p.getString("api_url", null)
        inputApiUrl.setText(savedApi ?: BuildConfig.DEFAULT_API_URL)
        accessToken = p.getString("access_token", null)
        userEmail = p.getString("user_email", "") ?: ""
        userRole = p.getString("user_role", "user") ?: "user"
        userPlanTier = p.getString("user_plan", "free") ?: "free"
    }

    private fun hasProAccess(): Boolean = userRole == "admin" || userPlanTier == "premium"

    private fun apiBase(): String {
        val raw = inputApiUrl.text.toString().trim().trimEnd('/')
        val resolved = raw.ifBlank { BuildConfig.DEFAULT_API_URL.trimEnd('/') }
        prefs().edit().putString("api_url", resolved).apply()
        return resolved
    }

    private fun wireListeners() {
        btnModeRegister.setOnClickListener {
            registerMode = true
            updateAuthModeUi()
        }
        btnModeLogin.setOnClickListener {
            registerMode = false
            updateAuthModeUi()
        }
        btnAuthSubmit.setOnClickListener { submitAuth() }
        btnLogout.setOnClickListener { logoutSession() }
        btnRefreshAccount.setOnClickListener { syncAccountAndServers() }
        btnConnect.setOnClickListener {
            if (isConnected) disconnectVpn() else runOneClickConnect()
        }
        btnOpenUri.setOnClickListener { openLatestUriInV2Ray() }
        btnAlwaysOnVpn.setOnClickListener {
            runCatching { startActivity(Intent(Settings.ACTION_VPN_SETTINGS)) }
        }
        btnToggleApiSettings.setOnClickListener {
            apiSettingsBox.visibility =
                if (apiSettingsBox.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        }
    }

    private fun updateAuthModeUi() {
        if (registerMode) {
            btnModeRegister.setBackgroundColor(getColor(R.color.neon_emerald))
            btnModeRegister.setTextColor(getColor(R.color.obsidian))
            btnModeLogin.setBackgroundColor(getColor(R.color.obsidian))
            btnModeLogin.setTextColor(getColor(R.color.text_primary))
            inputFullName.visibility = View.VISIBLE
            btnAuthSubmit.text = "Create Free Account & Enter"
        } else {
            btnModeLogin.setBackgroundColor(getColor(R.color.neon_emerald))
            btnModeLogin.setTextColor(getColor(R.color.obsidian))
            btnModeRegister.setBackgroundColor(getColor(R.color.obsidian))
            btnModeRegister.setTextColor(getColor(R.color.text_primary))
            inputFullName.visibility = View.GONE
            btnAuthSubmit.text = "Sign In"
        }
    }

    private fun renderSessionUi() {
        val signedIn = !accessToken.isNullOrBlank()
        authPanel.visibility = if (signedIn) View.GONE else View.VISIBLE
        vpnPanel.visibility = if (signedIn) View.VISIBLE else View.GONE

        if (!signedIn) {
            txtPlanBadge.text = "GUEST"
            return
        }

        val pro = hasProAccess()
        txtPlanBadge.text = when {
            userRole == "admin" -> "ADMIN · PRO"
            pro -> "PRO PLAN"
            else -> "FREE PLAN"
        }
        txtAccountInfo.text = "$userEmail\nDevices: $registeredDevices / $maxDevices"

        // Gate Pro-only controls cleanly while keeping Free features active immediately
        chkAdShield.isEnabled = pro
        if (!pro) chkAdShield.isChecked = false
        inputSplitApps.isEnabled = pro
        if (!pro) inputSplitApps.setText("")

        val transportItems = listOf(
            "VLESS + REALITY (TCP 443 · Stealth)",
            "Shadowsocks-2022 (AEAD)",
            "WireGuard Native (UDP)",
            if (pro) "WireGuard over TCP 443 REALITY (Pro)" else "WireGuard over TCP 443 (Pro Required)",
        )
        spinnerTransport.adapter = ArrayAdapter(
            this,
            android.R.layout.simple_spinner_dropdown_item,
            transportItems
        )

        val serverLabels = serverOptions.map { it.label }
        spinnerServer.adapter = ArrayAdapter(
            this,
            android.R.layout.simple_spinner_dropdown_item,
            serverLabels
        )
        updateConnectionUi()
    }

    private fun updateConnectionUi() {
        if (isConnected) {
            txtTunnelState.text = "CONNECTED · ENCRYPTED"
            txtTunnelState.setTextColor(getColor(R.color.neon_emerald))
            btnConnect.text = getString(R.string.disconnect_label)
        } else {
            txtTunnelState.text = "DISCONNECTED · READY"
            txtTunnelState.setTextColor(getColor(R.color.text_muted))
            txtTimerIp.text = "00:00:00 · Tap 1-Tap Auto-Connect"
            btnConnect.text = getString(R.string.connect_label)
        }
    }

    private fun friendlyNetworkError(url: String, ex: Exception): String {
        return when (ex) {
            is ConnectException, is UnknownHostException ->
                "Cannot reach SILENT VPN server at $url. Tap 'Server Endpoint Settings' below to set your public Control Plane URL or PC LAN IP."
            else -> ex.message ?: "Request failed"
        }
    }

    private fun submitAuth() {
        val api = apiBase()
        val fullName = inputFullName.text.toString().trim()
        val email = inputEmail.text.toString().trim()
        val password = inputPassword.text.toString()

        if (registerMode && fullName.length < 2) {
            txtStatus.text = "Enter your full name (2+ characters)."
            return
        }
        if (!email.contains("@") || password.length < 8) {
            txtStatus.text = "Enter a valid email and an 8+ character password."
            return
        }

        btnAuthSubmit.isEnabled = false
        txtStatus.text = if (registerMode) "Creating free account..." else "Signing in..."

        executor.execute {
            try {
                val jsonMedia = "application/json; charset=utf-8".toMediaType()
                val bodyObj = JSONObject()
                    .put("email", email)
                    .put("password", password)
                if (registerMode) bodyObj.put("full_name", fullName)

                val endpoint = if (registerMode) "$api/auth/register" else "$api/auth/login"
                val req = Request.Builder()
                    .url(endpoint)
                    .post(bodyObj.toString().toRequestBody(jsonMedia))
                    .build()
                val resp = client.newCall(req).execute()
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val detail = runCatching { JSONObject(body).optString("detail") }.getOrNull()
                    throw IllegalStateException(detail?.ifBlank { null } ?: "Auth error (${resp.code})")
                }

                val obj = JSONObject(body)
                val token = obj.getString("access_token")
                val userObj = obj.getJSONObject("user")

                prefs().edit()
                    .putString("access_token", token)
                    .putString("user_email", userObj.getString("email"))
                    .putString("user_role", userObj.getString("role"))
                    .putString("user_plan", userObj.getString("plan_tier"))
                    .apply()

                runOnUiThread {
                    accessToken = token
                    userEmail = userObj.getString("email")
                    userRole = userObj.getString("role")
                    userPlanTier = userObj.getString("plan_tier")
                    btnAuthSubmit.isEnabled = true
                    inputPassword.setText("")
                    txtStatus.text = "Welcome $userEmail! Syncing plan permissions & exit servers..."
                    renderSessionUi()
                    syncAccountAndServers()
                }
            } catch (ex: Exception) {
                runOnUiThread {
                    btnAuthSubmit.isEnabled = true
                    txtStatus.text = friendlyNetworkError(api, ex)
                }
            }
        }
    }

    private fun logoutSession() {
        disconnectVpn()
        prefs().edit()
            .remove("access_token")
            .remove("user_email")
            .remove("user_role")
            .remove("user_plan")
            .apply()
        accessToken = null
        userEmail = ""
        userRole = "user"
        userPlanTier = "free"
        latestShareUri = null
        btnOpenUri.isEnabled = false
        renderSessionUi()
        txtStatus.text = "Signed out cleanly."
    }

    private fun syncAccountAndServers() {
        val token = accessToken ?: return
        val api = apiBase()
        executor.execute {
            try {
                val meResp = client.newCall(
                    Request.Builder().url("$api/users/me").header("Authorization", "Bearer $token").build()
                ).execute()
                if (meResp.code == 401) {
                    runOnUiThread { logoutSession() }
                    return@execute
                }
                if (meResp.isSuccessful) {
                    val me = JSONObject(meResp.body?.string().orEmpty())
                    userEmail = me.getString("email")
                    userRole = me.getString("role")
                    userPlanTier = me.getString("plan_tier")
                    prefs().edit()
                        .putString("user_email", userEmail)
                        .putString("user_role", userRole)
                        .putString("user_plan", userPlanTier)
                        .apply()
                }

                val subResp = client.newCall(
                    Request.Builder().url("$api/users/me/subscription").header("Authorization", "Bearer $token").build()
                ).execute()
                if (subResp.isSuccessful) {
                    val sub = JSONObject(subResp.body?.string().orEmpty())
                    userPlanTier = sub.getString("plan_tier")
                    maxDevices = sub.getInt("max_devices")
                    registeredDevices = sub.getInt("registered_devices")
                }

                val srvResp = client.newCall(Request.Builder().url("$api/servers").build()).execute()
                val loaded = mutableListOf(
                    ServerOption(null, "Fastest Allowed Server (Auto)", "free", "online")
                )
                if (srvResp.isSuccessful) {
                    val arr = JSONArray(srvResp.body?.string().orEmpty())
                    for (i in 0 until arr.length()) {
                        val s = arr.getJSONObject(i)
                        val tier = s.getString("tier")
                        val status = s.getString("status")
                        val badge = if (status == "online") "ONLINE" else "PLANNED"
                        val lock = if (tier == "premium" && !hasProAccess()) " [PRO]" else ""
                        loaded.add(
                            ServerOption(
                                s.getString("id"),
                                "${s.getString("country")} (${s.getString("city")}) · $badge$lock",
                                tier,
                                status
                            )
                        )
                    }
                }

                runOnUiThread {
                    serverOptions = loaded
                    renderSessionUi()
                    txtStatus.text = "Account synced (${txtPlanBadge.text}). Ready to 1-Tap Connect."
                }
            } catch (ex: Exception) {
                runOnUiThread {
                    txtStatus.text = friendlyNetworkError(api, ex)
                }
            }
        }
    }

    private fun generateLocalX25519KeyPair(): Pair<String, String> {
        val gen = X25519KeyPairGenerator()
        gen.init(X25519KeyGenerationParameters(SecureRandom()))
        val kp = gen.generateKeyPair()
        val privBytes = (kp.private as X25519PrivateKeyParameters).encoded
        val pubBytes = (kp.public as X25519PublicKeyParameters).encoded
        return Base64.encodeToString(privBytes, Base64.NO_WRAP) to
            Base64.encodeToString(pubBytes, Base64.NO_WRAP)
    }

    private fun runOneClickConnect() {
        val token = accessToken ?: return
        val api = apiBase()

        val selectedIdx = spinnerServer.selectedItemPosition.coerceIn(0, serverOptions.lastIndex)
        val pickedServer = serverOptions[selectedIdx]
        if (pickedServer.id != null && pickedServer.tier == "premium" && !hasProAccess()) {
            txtStatus.text = "Premium region '${pickedServer.label}' requires SILENT Pro. Switch to 'Fastest Allowed Server (Auto)' or upgrade."
            return
        }

        val transportModes = listOf("vless-reality", "shadowsocks-2022", "wireguard", "wireguard-over-tls443")
        val selectedTransport = transportModes.getOrElse(spinnerTransport.selectedItemPosition) { "vless-reality" }
        if (selectedTransport == "wireguard-over-tls443" && !hasProAccess()) {
            txtStatus.text = "WireGuard-over-TCP-443 requires SILENT Pro."
            return
        }

        val dnsMode = when {
            chkAdShield.isChecked && hasProAccess() -> "adblock"
            chkMalwareShield.isChecked -> "malware"
            else -> "standard"
        }

        btnConnect.isEnabled = false
        txtStatus.text = "Selecting optimal server & generating local Curve25519 key..."

        executor.execute {
            try {
                val jsonMedia = "application/json; charset=utf-8".toMediaType()
                val targetServerId: String
                val serverLabel: String

                if (pickedServer.id != null) {
                    targetServerId = pickedServer.id
                    serverLabel = pickedServer.label
                } else {
                    val fastReq = Request.Builder()
                        .url("$api/servers/fastest")
                        .header("Authorization", "Bearer $token")
                        .build()
                    val fastResp = client.newCall(fastReq).execute()
                    val fastBody = fastResp.body?.string().orEmpty()
                    if (!fastResp.isSuccessful) {
                        val detail = runCatching { JSONObject(fastBody).optString("detail") }.getOrNull()
                        throw IllegalStateException(detail?.ifBlank { null } ?: "No eligible servers online (${fastResp.code}).")
                    }
                    val s = JSONObject(fastBody)
                    targetServerId = s.getString("id")
                    serverLabel = "${s.getString("country")} (${s.getString("city")})"
                }

                // Auto-rotate Free user's single slot cleanly if already occupied
                if (!hasProAccess()) {
                    val listResp = client.newCall(
                        Request.Builder().url("$api/devices").header("Authorization", "Bearer $token").build()
                    ).execute()
                    if (listResp.isSuccessful) {
                        val arr = JSONArray(listResp.body?.string().orEmpty())
                        for (i in 0 until arr.length()) {
                            val d = arr.getJSONObject(i)
                            if (!d.optBoolean("is_revoked", false)) {
                                client.newCall(
                                    Request.Builder()
                                        .url("$api/devices/${d.getInt("id")}")
                                        .delete()
                                        .header("Authorization", "Bearer $token")
                                        .build()
                                ).execute().close()
                            }
                        }
                    }
                }

                val (privKey, pubKey) = generateLocalX25519KeyPair()
                getSharedPreferences("silent_vpn_keys", MODE_PRIVATE)
                    .edit()
                    .putString(pubKey, privKey)
                    .apply()

                val devPayload = JSONObject()
                    .put("device_name", "Android (${android.os.Build.MODEL})")
                    .put("platform", "android")
                    .put("transport_mode", selectedTransport)
                    .put("server_id", targetServerId)
                    .put("public_key", pubKey)
                    .toString()

                val devResp = client.newCall(
                    Request.Builder()
                        .url("$api/devices")
                        .header("Authorization", "Bearer $token")
                        .post(devPayload.toRequestBody(jsonMedia))
                        .build()
                ).execute()
                val devBody = devResp.body?.string().orEmpty()
                if (!devResp.isSuccessful) {
                    val detail = runCatching { JSONObject(devBody).optString("detail") }.getOrNull()
                    throw IllegalStateException(detail?.ifBlank { null } ?: "Device error (${devResp.code})")
                }
                val devObj = JSONObject(devBody)
                val devId = devObj.getInt("id")
                val assignedIp = devObj.getString("assigned_ip")

                val cfgResp = client.newCall(
                    Request.Builder()
                        .url("$api/devices/$devId/config?transport=$selectedTransport&dns_mode=$dnsMode")
                        .header("Authorization", "Bearer $token")
                        .build()
                ).execute()
                val cfgObj = JSONObject(cfgResp.body?.string().orEmpty())
                val dns = cfgObj.optString("dns", "10.66.0.1")
                val shareUri = cfgObj.optString("share_uri", "")
                val splitApps = ArrayList(
                    inputSplitApps.text.toString()
                        .split(",")
                        .map { it.trim() }
                        .filter { it.isNotEmpty() }
                )

                val extras = Bundle().apply {
                    putString(SilentVpnTunnelService.EXTRA_SERVER_LABEL, serverLabel)
                    putString(SilentVpnTunnelService.EXTRA_ASSIGNED_IP, assignedIp)
                    putString(SilentVpnTunnelService.EXTRA_DNS, dns)
                    putBoolean(SilentVpnTunnelService.EXTRA_KILL_SWITCH, chkKillSwitch.isChecked)
                    putStringArrayList(SilentVpnTunnelService.EXTRA_SPLIT_APPS, splitApps)
                }

                runOnUiThread {
                    btnConnect.isEnabled = true
                    assignedIpText = assignedIp
                    latestShareUri = shareUri.ifBlank { null }
                    btnOpenUri.isEnabled = latestShareUri != null
                    txtStatus.text = "Connected $serverLabel ($selectedTransport · DNS $dns).\nTap Open in v2rayNG / Copy URI for external proxy apps too."
                    prepareAndStartVpn(extras)
                }
            } catch (ex: Exception) {
                runOnUiThread {
                    btnConnect.isEnabled = true
                    txtStatus.text = friendlyNetworkError(api, ex)
                }
            }
        }
    }

    private fun prepareAndStartVpn(extras: Bundle) {
        val prepareIntent = VpnService.prepare(this)
        if (prepareIntent != null) {
            pendingTunnelIntentExtras = extras
            vpnPermissionLauncher.launch(prepareIntent)
        } else {
            startTunnelService(extras)
        }
    }

    private fun startTunnelService(extras: Bundle) {
        val svcIntent = Intent(this, SilentVpnTunnelService::class.java).apply {
            putExtras(extras)
        }
        startService(svcIntent)
        isConnected = true
        connectedAtMs = System.currentTimeMillis()
        updateConnectionUi()
        uiHandler.removeCallbacks(timerTick)
        uiHandler.post(timerTick)
    }

    private fun disconnectVpn() {
        startService(
            Intent(this, SilentVpnTunnelService::class.java).setAction(
                SilentVpnTunnelService.ACTION_DISCONNECT
            )
        )
        isConnected = false
        uiHandler.removeCallbacks(timerTick)
        updateConnectionUi()
        txtStatus.text = "Tunnel disconnected."
    }

    private fun openLatestUriInV2Ray() {
        val uri = latestShareUri ?: return
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("SILENT VPN URI", uri))

        val deepLink = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("v2rayng://install-config?url=${Uri.encode(uri)}")
        )
        runCatching { startActivity(deepLink) }.onFailure {
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, uri)
            }
            startActivity(Intent.createChooser(shareIntent, "Copied! Share or Open in v2rayNG"))
        }
    }
}
