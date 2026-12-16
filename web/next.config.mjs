/** Статический экспорт: сайт — это просто файлы, расчёт идёт в браузере, сервер не нужен. */
const nextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
};
export default nextConfig;
