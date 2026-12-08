plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val defaultApiUrl: String =
    System.getenv("SILENT_API_URL")?.takeIf { it.isNotBlank() } ?: "http://127.0.0.1:8000/api/v1"

android {
    namespace = "com.silentvpn.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.silentvpn.android"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"
        buildConfigField("String", "DEFAULT_API_URL", "\"$defaultApiUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += setOf("META-INF/versions/**", "META-INF/LICENSE*")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.bouncycastle:bcprov-jdk18on:1.79")
}
