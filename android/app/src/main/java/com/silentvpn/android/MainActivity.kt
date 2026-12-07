package com.silentvpn.android

import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.os.Bundle
import android.util.Base64
import android.widget.Button
import android.widget.EditText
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
import org.json.JSONObject
import java.security.SecureRandom
import java.util.concurrent.Executors

/**
 * SILENT VPN Native Android Client:
 * 1) Authenticates with FastAPI Control Plane
 * 2) Generates Curve25519 keypair locally on-device (private key stays in Android SharedPreferences)
 * 3) Auto-selects fastest allowed server by user tier (Free vs Pro/Admin)
 * 4) Prepares VpnService TUN or exports real VLESS+REALITY / Shadowsocks-2022 URI into v2rayNG
 */
class MainActivity : AppCompatActivity() {

    private val client = OkHttpClient()
    private val executor = Executors.newSingleThreadExecutor()

    private lateinit var inputApiUrl: EditText
    private lateinit var inputEmail: EditText
    private lateinit var inputPassword: EditText
    private lateinit var btnConnect: Button
    private lateinit var btnOpenUri: Button
    private lateinit var txtStatus: TextView

    private var latestShareUri: String? = null
    private var pendingTunnelArgs: Triple<String, String, String>? = null

    private val vpnPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                pendingTunnelArgs?.let { (label, ip, dns) -> startTunnelService(label, ip, dns) }
            } else {
                txtStatus.text = "Android VPN permission denied by user."
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        inputApiUrl = findViewById(R.id.inputApiUrl)
        inputEmail = findViewById(R.id.inputEmail)
        inputPassword = findViewById(R.id.inputPassword)
        btnConnect = findViewById(R.id.btnConnect)
        btnOpenUri = findViewById(R.id.btnOpenUri)
        txtStatus = findViewById(R.id.txtStatus)

        btnConnect.setOnClickListener { runOneClickConnect() }
        btnOpenUri.setOnClickListener { openLatestUriInV2Ray() }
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
        val api = inputApiUrl.text.toString().trim().trimEnd('/')
        val email = inputEmail.text.toString().trim()
        val password = inputPassword.text.toString()

        if (email.isEmpty() || password.length < 8) {
            txtStatus.text = "Enter valid account email and password."
            return
        }

        btnConnect.isEnabled = false
        txtStatus.text = "Signing in & provisioning Curve25519 key..."

        executor.execute {
            try {
                val jsonMedia = "application/json; charset=utf-8".toMediaType()
                val loginPayload = JSONObject()
                    .put("email", email)
                    .put("password", password)
                    .toString()
                val loginReq = Request.Builder()
                    .url("$api/auth/login")
                    .post(loginPayload.toRequestBody(jsonMedia))
                    .build()
                val loginResp = client.newCall(loginReq).execute()
                val loginBody = loginResp.body?.string().orEmpty()
                if (!loginResp.isSuccessful) {
                    throw IllegalStateException("Login failed (${loginResp.code}): $loginBody")
                }
                val token = JSONObject(loginBody).getString("access_token")

                // Fetch fastest online server allowed for user's tier (Free vs Pro/Admin)
                val fastReq = Request.Builder()
                    .url("$api/servers/fastest")
                    .header("Authorization", "Bearer $token")
                    .build()
                val fastResp = client.newCall(fastReq).execute()
                val fastBody = fastResp.body?.string().orEmpty()
                if (!fastResp.isSuccessful) {
                    throw IllegalStateException("No online node available (${fastResp.code}): $fastBody")
                }
                val server = JSONObject(fastBody)
                val serverId = server.getString("id")
                val serverLabel = "${server.getString("country")} (${server.getString("city")})"

                // Generate Curve25519 keys locally on Android device
                val (privKey, pubKey) = generateLocalX25519KeyPair()
                getSharedPreferences("silent_vpn_keys", MODE_PRIVATE)
                    .edit()
                    .putString(pubKey, privKey)
                    .apply()

                val devPayload = JSONObject()
                    .put("device_name", "Android-App (${android.os.Build.MODEL})")
                    .put("platform", "android")
                    .put("transport_mode", "vless-reality")
                    .put("server_id", serverId)
                    .put("public_key", pubKey)
                    .toString()
                val devReq = Request.Builder()
                    .url("$api/devices")
                    .header("Authorization", "Bearer $token")
                    .post(devPayload.toRequestBody(jsonMedia))
                    .build()
                val devResp = client.newCall(devReq).execute()
                val devBody = devResp.body?.string().orEmpty()
                if (!devResp.isSuccessful) {
                    throw IllegalStateException("Device setup (${devResp.code}): $devBody")
                }
                val devObj = JSONObject(devBody)
                val devId = devObj.getInt("id")
                val assignedIp = devObj.getString("assigned_ip")

                val cfgReq = Request.Builder()
                    .url("$api/devices/$devId/config?transport=vless-reality")
                    .header("Authorization", "Bearer $token")
                    .build()
                val cfgResp = client.newCall(cfgReq).execute()
                val cfgObj = JSONObject(cfgResp.body?.string().orEmpty())
                val dns = cfgObj.optString("dns", "10.66.0.1")
                val shareUri = cfgObj.optString("share_uri", "")

                runOnUiThread {
                    latestShareUri = shareUri.ifBlank { null }
                    btnOpenUri.isEnabled = latestShareUri != null
                    btnConnect.isEnabled = true
                    txtStatus.text = "Provisioned $serverLabel\nAssigned IP: $assignedIp\nURI ready to launch."
                    prepareAndStartVpn(serverLabel, assignedIp, dns)
                }
            } catch (ex: Exception) {
                runOnUiThread {
                    btnConnect.isEnabled = true
                    txtStatus.text = "Error: ${ex.message}"
                }
            }
        }
    }

    private fun prepareAndStartVpn(label: String, assignedIp: String, dns: String) {
        val prepareIntent = VpnService.prepare(this)
        if (prepareIntent != null) {
            pendingTunnelArgs = Triple(label, assignedIp, dns)
            vpnPermissionLauncher.launch(prepareIntent)
        } else {
            startTunnelService(label, assignedIp, dns)
        }
    }

    private fun startTunnelService(label: String, assignedIp: String, dns: String) {
        val svcIntent = Intent(this, SilentVpnTunnelService::class.java).apply {
            putExtra(SilentVpnTunnelService.EXTRA_SERVER_LABEL, label)
            putExtra(SilentVpnTunnelService.EXTRA_ASSIGNED_IP, assignedIp)
            putExtra(SilentVpnTunnelService.EXTRA_DNS, dns)
        }
        startService(svcIntent)
    }

    private fun openLatestUriInV2Ray() {
        val uri = latestShareUri ?: return
        val deepLink = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("v2rayng://install-config?url=${Uri.encode(uri)}")
        )
        runCatching { startActivity(deepLink) }.onFailure {
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, uri)
            }
            startActivity(Intent.createChooser(shareIntent, "Share SILENT VPN Android Config"))
        }
    }
}
