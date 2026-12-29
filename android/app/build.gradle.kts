import java.util.Properties

plugins { id("com.android.application") }

// La firma delle versioni pubblicate sta fuori dalla cartella: chi non ce l'ha compila lo stesso, ma senza firma
val firma = Properties().apply {
    val f = File(System.getProperty("user.home"), ".android/mousetroller-firma.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "io.github.tonyphini.mousetroller"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.tonyphini.mousetroller"
        minSdk = 31            // Android 12: da qui i permessi del Bluetooth sono quelli nuovi. Il tablet ha Android 13
        targetSdk = 36
        versionCode = 2
        versionName = "0.8.0-tv"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { buildConfig = true }
    sourceSets.getByName("main").assets.srcDir("../../ricevitore/pagina")   // la pagina è una sola, per il browser e per l'app
    if (!firma.isEmpty) {
        signingConfigs.create("pubblica") {
            storeFile = File(firma.getProperty("file"))
            storePassword = firma.getProperty("password")
            keyAlias = firma.getProperty("nome")
            keyPassword = firma.getProperty("password")
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("pubblica")
    }
}
