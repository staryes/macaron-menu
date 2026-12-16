<template>
  <div ref="pageRoot" class="enki-name-vote" v-html="pageContent"></div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue';
import pageContent from '~/assets/name-vote/content.html?raw';
import { mountNameVote } from '~/assets/name-vote/ballot.js';
import '~/assets/name-vote/ballot.css';

const pageRoot = ref(null);
const config = useRuntimeConfig();
let removeBallot;

useHead({
  title: 'A new adventure, waiting for its names | Enki Atelier',
  bodyAttrs: { class: 'enki-name-vote-body' },
  meta: [
    { name: 'description', content: 'An early look at a new family adventure from Enki Atelier. Meet seven companions and help choose their names.' },
    { name: 'keywords', content: 'Enki Atelier, family adventure, character names, naming survey' },
    { name: 'robots', content: 'noindex, nofollow' },
    { name: 'theme-color', content: '#332b2d' },
    { property: 'og:url', content: 'https://enkiatelier.com/projects/a-new-adventure' },
    { property: 'og:title', content: 'Some stories begin with a name. | Enki Atelier' },
    { property: 'og:description', content: 'Seven companions. A world still unfolding. Help us choose the names they will carry.' },
    { property: 'og:image', content: 'https://enkiatelier.com/logo.png' },
    { name: 'twitter:title', content: 'Some stories begin with a name. | Enki Atelier' },
    { name: 'twitter:description', content: 'An early look at a new family adventure. Help choose the names of seven companions.' },
    { name: 'twitter:image', content: 'https://enkiatelier.com/logo.png' },
  ],
  link: [{ rel: 'canonical', href: 'https://enkiatelier.com/projects/a-new-adventure' }],
});

onMounted(() => {
  const form = pageRoot.value.querySelector('#naming-form');
  if (config.public.nameVoteEnabled === true || config.public.nameVoteEnabled === 'true') {
    form.dataset.voteEndpoint = '/api/name-vote';
  }
  removeBallot = mountNameVote(pageRoot.value);
});

onBeforeUnmount(() => removeBallot?.());
</script>

<style>
body.enki-name-vote-body {
  margin: 0;
}
</style>
