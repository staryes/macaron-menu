<template>
  <div class="bg-white text-[#1A1A1A]">

    <!-- Navigation Bar -->

    <!-- Article Header -->
    <header class="py-14 bg-[#FFF8EB] border-b border-[#DFC6E0]/40">
      <div class="max-w-[680px] mx-auto px-6">
        <p class="text-xs font-medium tracking-[2px] uppercase text-[#B586AC] mb-4">
        </p>
        <h1 class="text-3xl md:text-4xl font-bold text-[#1A1A1A] leading-tight mb-4" style="font-family: 'Lora', serif;">
          <!-- REPLACE: 文章標題 -->
          Article Title Goes Here
        </h1>
        <p class="text-sm text-[#B586AC]">
          <!-- REPLACE: 發布日期，格式例：May 5, 2026 -->
          Published on <!-- REPLACE: date -->
        </p>
      </div>
    </header>

    <!-- Article Body -->
    <article class="py-12 bg-white">
      <div class="max-w-[680px] mx-auto px-6 post-body">

        <!-- REPLACE: 以下為文章內文，使用 <p>、<h2>、<strong>、<blockquote>、<img> 等標籤 -->

        <p>
          <!-- REPLACE: 開場段落 -->
        </p>

        <h2><!-- REPLACE: 小標題 --></h2>
        <p>
          <!-- REPLACE: 段落內文 -->
        </p>

        <blockquote>
          <!-- REPLACE: 引用文字 -->
        </blockquote>

        <figure>
          <img src="" alt="<!-- REPLACE: 圖片 alt 描述 -->">
          <figcaption><!-- REPLACE: 圖片說明（選填）--></figcaption>
        </figure>

        <!-- REPLACE: 繼續新增段落 -->

      </div>
    </article>

    <!-- Article Bottom CTA (預設隱藏，移除 style="display:none" 即可開啟) -->
    <section
      id="post-email-cta"
      style="display: none;"
      class="py-12 bg-[#FFF8EB] border-t border-[#DFC6E0]/40"
    >
      <div class="max-w-[680px] mx-auto px-6">
        <div v-if="!optinSubmitted" class="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
          <div class="flex-1 min-w-0">
            <input
              v-model="optinEmail"
              type="email"
              placeholder="Your email — get the free starter guide"
              class="form-input w-full"
              :class="{ 'border-red-400': optinError }"
            >
            <p v-if="optinError" class="text-xs text-red-500 mt-1">{{ optinError }}</p>
          </div>
          <button
            @click="submitOptin"
            class="flex-shrink-0 px-6 py-3 bg-[#E0A939] text-[#1A1A1A] font-bold rounded-full hover:brightness-105 transition-all whitespace-nowrap"
          >
            Send Me the Guide
          </button>
        </div>
        <p v-else class="text-sm text-[#6B441E] font-medium">
          You're in! Check your inbox for the free guide.
          <span class="text-[#3D3D3D] font-normal">(Check spam if you don't see it.)</span>
        </p>
      </div>
    </section>

    <!-- More from the Studio -->
    <section class="py-14 bg-white border-t border-[#DFC6E0]/40">
      <div class="max-w-5xl mx-auto px-6">
        <h2 class="text-xl font-bold text-[#1A1A1A] mb-8" style="font-family: 'Lora', serif;">
          More from the Studio
        </h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <!-- REPLACE: 手動填入 2 篇相關文章卡片，格式同 blog/index.vue 的文章卡片 -->
          <!-- 待新增第二篇文章後填入 -->
        </div>
      </div>
    </section>

    <!-- Footer -->
    <footer class="bg-[#1A1A1A] text-white py-8 text-center px-4">
      <p class="text-sm text-white/60">
        <a href="mailto:info@enkiatelier.com" class="underline hover:text-[#E0A939] transition-colors">
          Email Us
        </a>
        · © 2025 Enki Atelier. All rights reserved.
      </p>
    </footer>

  </div>
</template>

<script setup>
import { ref } from 'vue';

// REPLACE: 更新此頁 SEO meta
useHead({
  title: '<!-- REPLACE: 文章標題 --> — Enki Atelier',
  meta: [
    { name: 'description', content: '<!-- REPLACE: 文章摘要，約 150 字 -->' }
  ]
})



// Email Opt-in
const optinEmail = ref('')
const optinError = ref('')
const optinSubmitted = ref(false)

function submitOptin() {
  optinError.value = ''
  const email = optinEmail.value.trim()
  if (!email) {
    optinError.value = 'Please enter your email address.'
    return
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRegex.test(email)) {
    optinError.value = 'Please enter a valid email address.'
    return
  }
  optinSubmitted.value = true
}
</script>

<style>

html {
  font-family: 'DM Sans', sans-serif;
  scroll-padding-top: 80px;
}

/* ─── Post Body Typography ─── */
.post-body {
  font-family: 'DM Sans', sans-serif;
  font-size: 1rem;
  color: #3D3D3D;
  line-height: 1.8;
}
.post-body p {
  margin-bottom: 1.6em;
}
.post-body h2 {
  font-family: 'Lora', serif;
  font-size: 1.4rem;
  font-weight: 700;
  color: #1A1A1A;
  margin-top: 2.4em;
  margin-bottom: 0.8em;
  line-height: 1.35;
}
.post-body strong {
  font-weight: 600;
  color: #1A1A1A;
}
.post-body blockquote {
  border-left: 4px solid #6B441E;
  padding-left: 1.25rem;
  margin: 2em 0;
  color: #6B441E;
  font-style: italic;
  font-family: 'Lora', serif;
  font-size: 1.05rem;
  line-height: 1.7;
  border-radius: 0;
}
.post-body img {
  width: 100%;
  height: auto;
  border-radius: 0.75rem;
  margin: 2em 0 0.5em;
}
.post-body figcaption {
  text-align: center;
  font-size: 0.8rem;
  color: #B586AC;
  margin-bottom: 2em;
}
.post-body figure {
  margin: 0;
}

/* Form */
.form-input {
  border: 1.5px solid rgba(223,198,224,0.6);
  border-radius: 0.6rem;
  padding: 0.6rem 0.85rem;
  display: block;
  width: 100%;
  font-family: 'DM Sans', sans-serif;
}
.form-input:focus {
  border-color: #6B441E;
  box-shadow: 0 0 0 3px rgba(107,68,30,0.1);
  outline: none;
}

/* Mobile */
@media (max-width: 640px) {
  .post-body h2 {
    font-size: 1.2rem;
  }
  .post-body {
    font-size: 0.95rem;
  }
}
</style>
