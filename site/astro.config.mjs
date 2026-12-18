// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// https://astro.build/config
export default defineConfig({
	site: 'https://open-dmo.pages.dev',
	integrations: [
		starlight({
			title: 'open-dmo',
			description: 'An aware AI DMO office, in your terminal. Local-first, air-gap by design, AGPL-3.0-only.',
			logo: {
				light: './src/assets/open-dmo-logo-light.svg',
				dark: './src/assets/open-dmo-logo-dark.svg',
				replacesTitle: true,
			},
			favicon: '/favicon.svg',
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/AlharbiAbdullah/open-dmo' },
			],
			customCss: ['./src/styles/custom.css'],
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'What is open-dmo', slug: 'guides/what-is-open-dmo' },
						{ label: 'How it works', slug: 'guides/how-it-works' },
						{ label: 'Install', slug: 'guides/install' },
					],
				},
				{
					label: 'Reference',
					items: [
						{ label: 'Commands', slug: 'reference/commands' },
					],
				},
			],
		}),
	],
});
