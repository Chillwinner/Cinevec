const config = {
  appId: "io.cinevec.mobile",
  appName: "CineVec",
  webDir: "dist",
  server: {
    // Allow connecting to LAN HTTP (192.168.x.x) and Tailscale (100.x.y.z) servers without Mixed-Content blocks
    androidScheme: "http",
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#FFFFFF",
  },
};

export default config;
