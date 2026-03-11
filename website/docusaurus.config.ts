import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const config: Config = {
  title: 'Sawt AI',
  tagline: 'Arabic-First Voice AI Platform - Enterprise Architecture Documentation',
  favicon: 'img/favicon.ico',

  future: {
    v4: true,
  },

  url: 'https://pjawade.github.io',
  baseUrl: '/AIPlay/',

  organizationName: 'pjawade',
  projectName: 'AIPlay',

  onBrokenLinks: 'warn',
  onBrokenMarkdownLinks: 'warn',

  markdown: {
    mermaid: true,
    format: 'md',
  },

  themes: ['@docusaurus/theme-mermaid'],

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          editUrl: 'https://github.com/pjawade/AIPlay/tree/main/website/',
          routeBasePath: 'docs',
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    image: 'img/docusaurus-social-card.jpg',
    colorMode: {
      defaultMode: 'light',
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: 'Sawt AI',
      logo: {
        alt: 'Sawt AI Logo',
        src: 'img/logo.svg',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'docsSidebar',
          position: 'left',
          label: 'Documentation',
        },
        {
          href: 'https://github.com/pjawade/AIPlay',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Documentation',
          items: [
            {
              label: 'Whitepaper',
              to: '/docs/whitepaper/product-vision-whitepaper',
            },
            {
              label: 'Architecture',
              to: '/docs/architecture/system-architecture-hld',
            },
            {
              label: 'API Design',
              to: '/docs/api-design/api-design-guidelines',
            },
          ],
        },
        {
          title: 'Technical',
          items: [
            {
              label: 'ADRs',
              to: '/docs/adrs/ADR-001-monorepo-vs-multirepo',
            },
            {
              label: 'Low-Level Design',
              to: '/docs/lld/control-plane-lld',
            },
            {
              label: 'Infrastructure',
              to: '/docs/infrastructure/gpu-serving-architecture',
            },
          ],
        },
        {
          title: 'More',
          items: [
            {
              label: 'GitHub',
              href: 'https://github.com/pjawade/AIPlay',
            },
          ],
        },
      ],
      copyright: `Copyright \u00a9 ${new Date().getFullYear()} Sawt AI. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'json', 'yaml', 'python', 'typescript', 'sql', 'go', 'hcl'],
    },
    mermaid: {
      theme: {light: 'default', dark: 'dark'},
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
