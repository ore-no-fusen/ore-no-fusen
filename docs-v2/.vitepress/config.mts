import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { designNavigation } from './design-navigation.mjs'
import { designTables } from './design-tables.mjs'
import { htmlBaseLinks } from './html-links.mjs'

const docsBase = '/ore-no-fusen/'

// https://vitepress.dev/reference/site-config
export default withMermaid(defineConfig({
  title: '俺の付箋',
  description: 'DESIGN DOCS PORTAL',
  base: docsBase,
  markdown: {
    config(md) {
      md.use(htmlBaseLinks, docsBase)
      md.use(designTables)
    }
  },
  head: [
    ['script', { defer: '', src: 'https://cloud.umami.is/script.js', 'data-website-id': 'ab93c6f7-275c-43f5-a539-7f399e98e27f' }],
    ['meta', { name: 'google-site-verification', content: 'pofQfdwMUYp6bCxtOlqPb52NCLpYSF6LiUoRCCFbLWw' }]
  ],
  mermaid: {
    sequence: {
      messageMargin: 12,
      mirrorActors: false,
      height: 28,
      boxMargin: 6,
      noteMargin: 8,
    }
  },
  themeConfig: {
    nav: [
      { text: 'ユーザーガイド', link: '/user-guide/' },
      { text: 'English Guide', link: '/en/user-guide/' },
      { text: '設計書ポータル', link: '/' }
    ],

    sidebar: {
      '/en/user-guide/': [
        {
          text: 'User Guide',
          items: [
            { text: 'Help Home', link: '/en/user-guide/' },
            { text: 'Install and Get Started', link: '/en/user-guide/install' },
            { text: 'Basic Use', link: '/en/user-guide/basic' },
            { text: 'Advanced Use', link: '/en/user-guide/advanced' },
            { text: 'iPhone Sync', link: '/en/user-guide/iphone' },
            { text: 'Troubleshooting', link: '/en/user-guide/troubleshooting' },
            { text: 'Comic Guide', link: '/en/user-guide/comic' }
          ]
        }
      ],
      '/user-guide/': [
        {
          text: 'ユーザーガイド',
          items: [
            { text: 'ヘルプトップ', link: '/user-guide/' },
            { text: 'はじめに・インストール', link: '/user-guide/install' },
            { text: '基本の使い方', link: '/user-guide/basic' },
            { text: 'くわしい使い方', link: '/user-guide/advanced' },
            { text: 'iPhone連携', link: '/user-guide/iphone' },
            { text: '困ったときに', link: '/user-guide/troubleshooting' },
            { text: '漫画で学ぶ', link: '/user-guide/comic' }
          ]
        }
      ],
      '/': designNavigation
    },

    search: {
      provider: 'local'
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/ore-no-fusen/ore-no-fusen' }
    ]
  }
}))
