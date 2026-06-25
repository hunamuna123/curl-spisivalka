export default defineNuxtConfig({
  ssr: false,
  devtools: { enabled: false },
  app: {
    baseURL: "/admin/",
    head: {
      title: "hunadev cdn",
      meta: [{ name: "viewport", content: "width=device-width, initial-scale=1" }],
    },
  },
  nitro: {
    // produce a fully static SPA in .output/public
    preset: "static",
  },
});
