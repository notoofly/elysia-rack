import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'elysia-rack Documentation',
  titleTemplate: ':title - elysia-rack',
  description:
    'Model-driven CRUD rack for Elysia: REST + QUERY routes, validation, authorization, OpenAPI metadata, adapters, and a React panel.',
  base: '/elysia-rack/docs/',
  lang: 'en-US',
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: [/LICENSE/],

  head: [
    ['meta', { name: 'theme-color', content: '#0f172a' }],
    ['meta', { name: 'viewport', content: 'width=device-width, initial-scale=1.0' }],
  ],

  themeConfig: {
    nav: [
      { text: 'Get Started', link: '/get-started/', activeMatch: '^/get-started/' },
      { text: 'Guides', link: '/guides/', activeMatch: '^/guides/' },
      { text: 'Tools', link: '/tools/', activeMatch: '^/tools/' },
      { text: 'Reference', link: '/reference/', activeMatch: '^/reference/' },
      {
        text: 'Troubleshooting',
        link: '/troubleshooting/',
        activeMatch: '^/troubleshooting/',
      },
      { text: 'Studio', link: 'https://notoofly.github.io/elysia-rack/studio/' },
    ],

    sidebar: {
      '/get-started/': [
        {
          text: 'Get Started',
          collapsed: false,
          items: [
            { text: 'Overview', link: '/get-started/' },
            { text: 'Prerequisites', link: '/get-started/prerequisites' },
            { text: 'Installation', link: '/get-started/installation' },
            { text: 'Quickstart', link: '/get-started/quickstart' },
          ],
        },
        {
          text: 'Concepts',
          collapsed: false,
          items: [
            { text: 'Configuration basics', link: '/get-started/configuration' },
          ],
        },
      ],
      '/guides/': [
        {
          text: 'Guides',
          collapsed: false,
          items: [
            { text: 'Overview', link: '/guides/' },
            { text: 'Basic usage', link: '/guides/basic-usage' },
            { text: 'Common workflows', link: '/guides/common-workflows' },
            { text: 'Advanced usage', link: '/guides/advanced-usage' },
          ],
        },
      ],
      '/tools/': [
        {
          text: 'Tools',
          collapsed: false,
          items: [
            { text: 'Overview', link: '/tools/' },
            { text: 'Rack resource', link: '/tools/rack' },
            { text: 'Dashboard', link: '/tools/dashboard' },
            { text: 'React plugin', link: '/tools/react-plugin' },
            { text: 'Query and filters', link: '/tools/query' },
            { text: 'Idempotency', link: '/tools/idempotency' },
            { text: 'OpenAPI metadata', link: '/tools/openapi' },
          ],
        },
        {
          text: 'Security tools',
          collapsed: false,
          items: [
            { text: 'Authorization', link: '/tools/authorization' },
            { text: 'Better Auth Admin', link: '/tools/better-auth' },
          ],
        },
        {
          text: 'Data adapters',
          collapsed: false,
          items: [
            { text: 'Drizzle adapter', link: '/tools/drizzle' },
            { text: 'Prisma adapter', link: '/tools/prisma' },
            { text: 'ExcelJS adapter', link: '/tools/exceljs' },
            { text: 'Google Sheets adapter', link: '/tools/google-sheets' },
          ],
        },
      ],
      '/reference/': [
        {
          text: 'Reference',
          collapsed: false,
          items: [
            { text: 'Overview', link: '/reference/' },
            { text: 'Configuration reference', link: '/reference/configuration' },
            { text: 'API routes and responses', link: '/reference/api-routes' },
            { text: 'FAQ', link: '/reference/faq' },
          ],
        },
        {
          text: 'Deep reference',
          collapsed: true,
          items: [
            { text: 'Exports and types', link: '/reference/exports' },
          ],
        },
      ],
      '/troubleshooting/': [
        {
          text: 'Troubleshooting',
          collapsed: false,
          items: [
            { text: 'Overview', link: '/troubleshooting/' },
            { text: 'Common issues', link: '/troubleshooting/common-issues' },
          ],
        },
      ],
    },

    outline: {
      level: [2, 3],
      label: 'Di halaman ini',
    },

    search: {
      provider: 'local',
      options: {
        detailedView: true,
      },
      // Optional Algolia DocSearch configuration. Replace the local search
      // block above with this block after provisioning a DocSearch index.
      // provider: 'algolia',
      // options: {
      //   appId: 'YOUR_APP_ID',
      //   apiKey: 'YOUR_SEARCH_API_KEY',
      //   indexName: 'YOUR_INDEX_NAME',
      //   searchParameters: {
      //     facetFilters: ['version:0.8.5'],
      //   },
      // },
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/notoofly/elysia-rack' },
    ],

    editLink: {
      pattern: 'https://github.com/notoofly/elysia-rack/edit/docs/docs/:path',
      text: 'Edit this page on GitHub',
    },

    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © notoofly',
    },
  },
})
