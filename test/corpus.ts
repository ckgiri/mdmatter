// Real-world front matter styles, written the way each tool's docs and starters write them.
// Each entry is a whole Markdown file. `yaml: true` entries are compared with gray-matter.

export interface Sample {
  name: string;
  file: string;
  /** Compare data and content with gray-matter (YAML front matter only). */
  compare?: boolean;
}

export const corpus: Sample[] = [
  {
    name: "Jekyll post",
    compare: true,
    file: `---
layout: post
title:  "Welcome to Jekyll!"
date:   2024-01-15 10:30:00 +0530
categories: jekyll update
tags: [getting-started, blog]
permalink: /blog/:year/:month/:title/
published: true
---
You'll find this post in your \`_posts\` directory.

{% highlight ruby %}
def print_hi(name)
  puts "Hi, #{name}"
end
{% endhighlight %}
`,
  },
  {
    name: "Jekyll page with defaults and nested data",
    compare: true,
    file: `---
layout: page
title: About
author:
  name: Asha Rao
  twitter: asha_rao
  email: asha@example.com
excerpt_separator: <!--more-->
sitemap: false
redirect_from:
  - /about-us/
  - /team/
---
This is the about page.
<!--more-->
More details here.
`,
  },
  {
    name: "Hugo YAML",
    compare: true,
    file: `---
title: "My First Post"
date: 2024-03-01T08:00:00-07:00
draft: false
description: A short description, with a comma.
weight: 10
tags:
  - hugo
  - static-site
categories: ["Tech"]
cover:
  image: "/images/cover.png"
  alt: "Cover image"
  relative: false
aliases: [/old-url/, /older-url/]
---

## Introduction

Hugo is fast.
`,
  },
  {
    name: "Astro blog post",
    compare: true,
    file: `---
title: 'Markdown Style Guide'
description: 'Here is a sample of some basic Markdown syntax that can be used when writing Markdown content in Astro.'
pubDate: 'Jun 19 2024'
updatedDate: 2024-07-01
heroImage: '/blog-placeholder-1.jpg'
---

Here is a sample of some basic Markdown syntax.

---

## Headings
`,
  },
  {
    name: "Astro layout front matter",
    compare: true,
    file: `---
layout: ../../layouts/MarkdownPostLayout.astro
title: 'My First Blog Post'
pubDate: 2022-07-01
description: 'This is the first post of my new Astro blog.'
author: 'Astro Learner'
image:
    url: 'https://docs.astro.build/assets/rose.webp'
    alt: 'The Astro logo on a dark background with a pink glow.'
tags: ["astro", "blogging", "learning in public"]
---
# My First Blog Post
`,
  },
  {
    name: "Next.js MDX blog",
    compare: true,
    file: `---
title: 'When to Use Static Generation v.s. Server-side Rendering'
date: '2020-01-02'
author:
  name: Tim Neutkens
  picture: '/assets/blog/authors/tim.jpeg'
ogImage:
  url: '/assets/blog/hello-world/cover.jpg'
---

import { Chart } from '../components/chart'

We recommend using **Static Generation** whenever possible.

<Chart year={2020} />

\`\`\`yaml
---
not: front matter
---
\`\`\`
`,
  },
  {
    name: "Docusaurus doc",
    compare: true,
    file: `---
id: doc-markdown
title: Docs Markdown Features
hide_title: false
hide_table_of_contents: false
sidebar_label: Markdown
sidebar_position: 3
pagination_label: Markdown features
custom_edit_url: https://github.com/facebook/docusaurus/edit/main/docs/api-doc-markdown.md
description: How do I find you when I cannot solve this problem
keywords:
  - docs
  - docusaurus
tags: [docusaurus]
image: https://i.imgur.com/mErPwqL.png
slug: /myDoc
last_update:
  date: 1/1/2000
  author: custom author name
---

# Markdown Features

My Document Markdown content
`,
  },
  {
    name: "Docusaurus blog with authors and anchors",
    compare: true,
    file: `---
slug: welcome
title: Welcome
authors:
  - name: Joel Marcey
    title: Co-creator of Docusaurus 1
    url: https://github.com/JoelMarcey
    image_url: https://github.com/JoelMarcey.png
    socials: &socials
      x: joelmarcey
      github: JoelMarcey
  - name: Sébastien Lorber
    title: Docusaurus maintainer
    socials: *socials
tags: [facebook, hello, docusaurus]
---

Blog posts support [Docusaurus Markdown features](https://docusaurus.io/docs/markdown-features).
`,
  },
  {
    name: "Obsidian note",
    compare: true,
    file: `---
aliases:
  - Daily note
  - "2024-05-06"
tags:
  - journal
  - "#idea"
cssclasses: wide-page
created: 2024-05-06T09:15
rating: 4.5
done: false
related: "[[Project Alpha]]"
links: ["[[Note A]]", "[[Note B|B]]"]
---
# Monday

- [ ] Write the report
- [x] Read [[Project Alpha]]
`,
  },
  {
    name: "Eleventy page",
    compare: true,
    file: `---
layout: layouts/post.njk
title: This is my first post.
description: This is a post on My Blog about agile frameworks.
date: 2018-05-01
tags:
  - another tag
  - number 2
eleventyNavigation:
  key: Home
  order: 1
permalink: "/{{ title | slugify }}/"
eleventyExcludeFromCollections: false
---
Leverage agile frameworks to provide a robust synopsis for high level overviews.
`,
  },
  {
    name: "VitePress home page",
    compare: true,
    file: `---
layout: home

hero:
  name: "VitePress"
  text: "Vite & Vue powered static site generator."
  tagline: Markdown to Beautiful Docs in Minutes
  actions:
    - theme: brand
      text: Get Started
      link: /guide/what-is-vitepress
    - theme: alt
      text: View on GitHub
      link: https://github.com/vuejs/vitepress

features:
  - icon: 📝
    title: Focus on Your Content
    details: Effortlessly create beautiful documentation sites with just markdown.
  - icon:
      src: /vue.svg
    title: Enjoy the Vue DX
    details: Use Vue components directly in markdown, with hot module replacement.
---
`,
  },
  {
    name: "VitePress doc with outline settings",
    compare: true,
    file: `---
outline: [2, 3]
editLink: true
lastUpdated: false
head:
  - - meta
    - name: description
      content: hello
  - - meta
    - name: keywords
      content: super duper SEO
---
# Routing
`,
  },
  {
    name: "Hexo post",
    compare: true,
    file: `---
title: Hello World
date: 2013/7/13 20:46:25
updated: 2024-01-02 03:04:05
tags:
- hexo
- first post
categories:
- [Diary, Life]
- Notes
comments: true
---
Welcome to [Hexo](https://hexo.io/)! This is your very first post.
<!-- more -->
The rest of the post.
`,
  },
  {
    name: "Gatsby / Contentlayer style with block scalars",
    compare: true,
    file: `---
title: Using block scalars
summary: >
  A folded summary that spans
  several lines in the source.
code: |
  const a = 1;
  console.log(a);
note: |-
  No trailing newline here.
keep: |+
  Keeps the trailing newlines.

draft: false
---
Body text.
`,
  },
  {
    name: "Quoted strings and escapes",
    compare: true,
    file: `---
title: "Colons: and #hashes"
single: 'It''s quoted'
escaped: "Tab\\tand newline\\n and unicode \\u00e9"
empty: ""
nothing:
tilde: ~
version: "1.10"
zip: 01234
hex: 0xFF
float: 3.14
sci: 6.02e23
neg: -42
yes_string: yes
on_string: on
url: https://example.com/path?query=1#anchor
email: someone@example.com
---
Content
`,
  },
  {
    name: "Windows line endings",
    compare: true,
    file: "---\r\ntitle: Windows file\r\ntags:\r\n  - a\r\n  - b\r\ndescription: |\r\n  Line one\r\n  Line two\r\n---\r\n# Heading\r\n\r\nText.\r\n",
  },
  {
    name: "Byte order mark",
    compare: true,
    file: String.fromCharCode(0xfeff) + "---\ntitle: With BOM\n---\nContent\n",
  },
  {
    name: "Empty front matter",
    compare: true,
    file: "---\n---\n# Just content\n",
  },
  {
    name: "Comment-only front matter",
    compare: true,
    file: "---\n# draft: true\n---\nContent\n",
  },
  {
    name: "No front matter",
    compare: true,
    file: "# Title\n\nJust Markdown, no front matter.\n",
  },
  {
    name: "Horizontal rules in the content",
    compare: true,
    file: "---\ntitle: Rules\n---\nIntro\n\n---\n\nMore\n\n---\n",
  },
  {
    name: "Code block with front matter inside the content",
    compare: true,
    file: "---\ntitle: Example\n---\nHere's how front matter looks:\n\n```md\n---\ntitle: Inner\n---\n```\n",
  },
  {
    name: "Unicode and emoji",
    compare: true,
    file: "---\ntitle: नमस्ते दुनिया\nemoji: 🚀✨\nauthor: Zoë Ångström\nquote: “Smart quotes”\n---\nनमस्ते\n",
  },
  {
    name: "Merge keys",
    compare: true,
    file: `---
defaults: &defaults
  layout: post
  comments: true
post:
  <<: *defaults
  title: Merged
other:
  <<: *defaults
  comments: false
---
`,
  },
  {
    name: "Front matter only, no trailing newline",
    compare: true,
    file: "---\ntitle: Only front matter\n---",
  },
  {
    name: "Nested lists and maps",
    compare: true,
    file: `---
menu:
  main:
    - name: Home
      url: /
      weight: 1
    - name: Blog
      url: /blog/
      children:
        - name: Archive
          url: /blog/archive/
matrix:
  - [1, 2, 3]
  - [4, 5, 6]
inline: {a: 1, b: [x, y], c: {d: e}}
---
`,
  },
  {
    name: "Pandoc metadata ending with ...",
    file: "---\ntitle: Pandoc\nauthor: [A, B]\n...\nContent\n",
  },
  {
    name: "Hugo TOML",
    file: `+++
title = "Spf13 Vim 3.0 Release and New Website"
description = "spf13-vim is a cross platform distribution of vim plugins and resources for Vim."
tags = [ ".vimrc", "plugins", "spf13-vim", "vim" ]
date = 2012-04-06
lastmod = 2024-01-15T10:20:30Z
draft = false
weight = 10
categories = [
  "Development",
  "VIM",
]
slug = "spf13-vim-3-0-release-and-new-website"

[params]
  author = 'Steve Francia'
  rating = 4.5

[[resources]]
  src = "images/sunset.jpg"
  name = "header"

[[resources]]
  src = "documents/guide.pdf"
  title = "Guide"
+++

Content of the file goes here.
`,
  },
  {
    name: "Hugo JSON",
    file: `{
  "title": "Spf13 Vim 3.0 Release and New Website",
  "description": "spf13-vim is a cross platform distribution of vim plugins and resources for Vim.",
  "tags": [ ".vimrc", "plugins", "spf13-vim", "vim" ],
  "date": "2012-04-06",
  "categories": [ "Development", "VIM" ],
  "slug": "spf13-vim-3-0-release-and-new-website",
  "params": { "nested": { "braces": "{ and }" } }
}

Content of the file goes here.
`,
  },
  {
    name: "JSON with a language hint",
    file: '---json\n{\n  "title": "JSON front matter",\n  "count": 3\n}\n---\nBody\n',
  },
  {
    name: "TOML with a language hint",
    file: '---toml\ntitle = "TOML front matter"\ncount = 3\n---\nBody\n',
  },
  {
    name: "MDX starting with an expression",
    file: "{/* A comment in MDX */}\n\n# Title\n",
  },
];
