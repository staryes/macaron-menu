<template>
  <header class="enki-site-header" @keydown.esc="closeMenu">
    <div class="enki-nav-row">
      <a class="enki-nav-logo" href="/#hero" aria-label="Enki Atelier home">
        <img src="/logo.png" width="136" height="72" alt="Enki Atelier Logo">
      </a>
      <nav class="enki-desktop-links" aria-label="Main navigation">
        <a v-for="link in links" :key="link.label" :href="link.href" :aria-current="currentPage(link)">{{ link.label }}</a>
      </nav>
      <button
        ref="menuButton"
        class="enki-menu-button"
        type="button"
        :aria-expanded="menuOpen"
        aria-controls="enki-mobile-links"
        @click="menuOpen = !menuOpen"
      >
        {{ menuOpen ? 'Close' : 'Menu' }}
        <span aria-hidden="true">{{ menuOpen ? '×' : '☰' }}</span>
      </button>
    </div>
    <nav v-show="menuOpen" id="enki-mobile-links" class="enki-mobile-links" aria-label="Mobile navigation">
      <a v-for="link in links" :key="link.label" :href="link.href" :aria-current="currentPage(link)" @click="menuOpen = false">{{ link.label }}</a>
    </nav>
  </header>
</template>

<script setup>
import { ref, watch } from 'vue';

const route = useRoute();
const menuOpen = ref(false);
const menuButton = ref(null);
const links = [
  { label: 'Home', href: '/#hero', section: 'home' },
  { label: 'Our Philosophy', href: '/#philosophy' },
  { label: 'Kits', href: '/#themes' },
  { label: 'New Project', href: '/projects/a-new-adventure', section: 'project' },
  { label: 'Gallery', href: '/#gallery' },
  { label: 'Buy Now', href: '/#cta' },
  { label: '3D Pen Guide', href: '/#pens' },
  { label: 'Blog', href: '/blog', section: 'blog' },
  { label: 'FAQ', href: '/#faq' },
  { label: 'Contact Us', href: '/#contact' },
];

function currentPage(link) {
  const section = route.path.startsWith('/projects/a-new-adventure') ? 'project'
    : route.path.startsWith('/blog') ? 'blog' : route.path === '/' ? 'home' : null;
  return link.section && link.section === section ? 'page' : undefined;
}

function closeMenu() {
  if (!menuOpen.value) return;
  menuOpen.value = false;
  menuButton.value?.focus();
}

watch(() => route.fullPath, () => { menuOpen.value = false; });
</script>

<style scoped>
.enki-site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  padding: 0;
  border-bottom: 1px solid #dfc6e066;
  background: #fff8eb;
  color: #3d3d3d;
  font-family: Arial, sans-serif;
  box-shadow: 0 1px 4px #6b441e08;
}
.enki-site-header * { box-sizing: border-box; }
.enki-nav-row {
  width: 100%;
  max-width: 1440px;
  min-height: 96px;
  margin: 0 auto;
  padding: 10px clamp(24px, 4vw, 64px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 32px;
}
.enki-nav-logo { display: flex; flex: none; align-items: center; }
.enki-nav-logo img { display: block; width: 136px; height: 72px; object-fit: contain; }
.enki-desktop-links { display: none; }
.enki-site-header nav a {
  display: flex;
  align-items: center;
  min-height: 44px;
  color: #3d3d3d;
  font-size: 14px;
  line-height: 1.4;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
}
.enki-site-header nav a:hover { color: #6b441e; text-decoration: underline; text-underline-offset: 5px; }
.enki-site-header nav a[aria-current="page"] { color: #6b441e; font-weight: 700; text-decoration: underline; text-decoration-color: #e0a939; text-underline-offset: 6px; text-decoration-thickness: 2px; }
.enki-site-header a:focus-visible, .enki-menu-button:focus-visible { outline: 3px solid #8c5f39; outline-offset: 4px; }
.enki-menu-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 48px;
  padding: 10px 14px;
  border: 1px solid #cdbbab;
  border-radius: 10px;
  background: transparent;
  color: #6b441e;
  font: 500 14px/1.4 Arial, sans-serif;
  cursor: pointer;
}
.enki-menu-button span { font-size: 20px; line-height: 1; }
.enki-mobile-links {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 24px;
  max-height: calc(100dvh - 96px);
  overflow-y: auto;
  padding: 12px clamp(24px, 4vw, 64px) 20px;
  border-top: 1px solid #dfc6e066;
}
@media (min-width: 1200px) {
  .enki-desktop-links { display: flex; align-items: center; justify-content: flex-end; gap: clamp(14px, 1.3vw, 20px); margin-left: auto; }
  .enki-menu-button, .enki-mobile-links { display: none !important; }
}
@media (max-width: 480px) {
  .enki-nav-row { min-height: 80px; padding-top: 8px; padding-bottom: 8px; gap: 16px; }
  .enki-nav-logo img { width: 116px; height: 62px; }
  .enki-mobile-links { max-height: calc(100dvh - 80px); gap: 2px 16px; }
}
</style>
