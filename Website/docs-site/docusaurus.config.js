/** @type {import('@docusaurus/types').Config} */
const config = {
  title: '實習指南｜不幹了',
  url: 'https://www.buganle.com',
  baseUrl: '/docs/',
  trailingSlash: true,
  onBrokenLinks: 'throw',
  i18n: { defaultLocale: 'zh-TW', locales: ['zh-TW'] },
  presets: [['classic', {
    // Enable the docs plugin when the first article is added.
    docs: false,
    blog: false,
    theme: { customCss: './src/css/custom.css' },
  }]],
  themeConfig: {
    colorMode: { defaultMode: 'light', respectPrefersColorScheme: true },
    navbar: {
      title: '不幹了 · Docs',
      items: [
        { to: '/', label: '實習指南', position: 'left' },
        { href: 'https://www.buganle.com/', label: '回官網', position: 'right' },
      ],
    },
    footer: {
      style: 'light',
      links: [{ title: '不幹了', items: [
        { label: '官方網站', href: 'https://www.buganle.com/' },
        { label: '聯絡我們', href: 'mailto:admin@buganle.com' },
      ] }],
      copyright: '不幹了',
    },
  },
};
export default config;
