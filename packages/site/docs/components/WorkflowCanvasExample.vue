<script setup lang="ts">
import { ref, watch } from 'vue';
import { useData, withBase } from 'vitepress';

const props = defineProps<{ locale: 'en' | 'zh' }>();
const { isDark } = useData();
const shell = ref<HTMLElement>();
const frame = ref<HTMLIFrameElement>();
const loaded = ref(false);
const fullscreenError = ref(false);
const source = withBase('/workflow-canvas/index.html');
// Keep the iframe URL stable: changing appearance must not reload users' work.
const initialSource = `${source}?theme=${isDark.value ? 'dark' : 'light'}`;
function syncAppearance() {
  frame.value?.contentWindow?.postMessage(
    {
      type: 'workflow-appearance',
      appearance: isDark.value ? 'dark' : 'light',
    },
    location.origin,
  );
}
function loadedFrame() {
  loaded.value = true;
  syncAppearance();
}
watch(isDark, syncAppearance);
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await shell.value?.requestFullscreen();
  } catch {
    fullscreenError.value = true;
  }
}
</script>

<template>
  <main ref="shell" class="workflow-example">
    <header class="workflow-example-bar">
      <a
        :href="
          withBase(
            locale === 'zh'
              ? '/zh/example/solar-system'
              : '/example/solar-system',
          )
        "
      >
        ← {{ props.locale === 'zh' ? '返回示例' : 'Back to examples' }}
      </a>
      <span class="workflow-example-title"
        >{{ locale === 'zh' ? '节点工作流' : 'Workflow canvas' }}
        <span>· ECS / WebGL</span></span
      >
      <nav :aria-label="locale === 'zh' ? '示例选项' : 'Example options'">
        <a
          :href="
            withBase(
              locale === 'zh'
                ? '/example/workflow-canvas'
                : '/zh/example/workflow-canvas',
            )
          "
        >
          {{ locale === 'zh' ? 'English' : '简体中文' }}
        </a>
        <button
          type="button"
          @click="isDark = !isDark"
          :aria-label="locale === 'zh' ? '切换外观' : 'Toggle appearance'"
        >
          {{
            locale === 'zh'
              ? isDark
                ? '浅色模式'
                : '深色模式'
              : isDark
              ? 'Light mode'
              : 'Dark mode'
          }}
        </button>
        <button type="button" @click="fullscreen">
          {{ locale === 'zh' ? '全屏' : 'Fullscreen' }} ⛶
        </button>
        <a
          :href="`${source}?theme=${isDark ? 'dark' : 'light'}`"
          target="_blank"
          rel="noopener"
        >
          {{ locale === 'zh' ? '独立打开' : 'Open standalone' }} ↗
        </a>
      </nav>
    </header>
    <p v-if="!loaded" class="workflow-example-loading" role="status">
      {{
        locale === 'zh' ? '正在加载工作流画布…' : 'Loading the workflow canvas…'
      }}
    </p>
    <p v-if="fullscreenError" class="workflow-example-notice" role="status">
      {{
        locale === 'zh'
          ? '浏览器不支持全屏，请使用“独立打开”。'
          : 'Fullscreen is unavailable. Use “Open standalone” instead.'
      }}
    </p>
    <iframe
      ref="frame"
      :src="initialSource"
      :title="
        locale === 'zh' ? 'FRAME 节点工作流画布' : 'FRAME node workflow canvas'
      "
      allow="fullscreen"
      allowfullscreen
      @load="loadedFrame"
    ></iframe>
  </main>
</template>

<style scoped>
.workflow-example {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100dvh;
  overflow: hidden;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-base);
}
.workflow-example-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 24px;
  min-height: 48px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  font-size: 12px;
}
.workflow-example-bar a,
.workflow-example-bar button {
  color: var(--vp-c-text-2);
  text-decoration: none;
  white-space: nowrap;
}
.workflow-example-bar a:hover,
.workflow-example-bar button:hover {
  color: var(--vp-c-brand-1);
}
.workflow-example-bar :focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 4px;
}
.workflow-example-title {
  color: var(--vp-c-text-1);
  font-weight: 600;
}
.workflow-example-title span {
  color: var(--vp-c-text-2);
  font-size: 11px;
  font-weight: 400;
}
.workflow-example-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  margin-left: auto;
}
.workflow-example-bar button {
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
  padding: 0;
}
.workflow-example iframe {
  flex: 1;
  width: 100%;
  min-height: 0;
  border: 0;
}
.workflow-example-loading {
  position: absolute;
  top: 70px;
  left: 25px;
  color: var(--vp-c-text-2);
  font-size: 12px;
  pointer-events: none;
}
.workflow-example-notice {
  margin: 0;
  padding: 8px 18px;
  font-size: 12px;
}
@media (max-width: 760px) {
  .workflow-example-title {
    display: none;
  }
  .workflow-example-bar {
    flex-wrap: wrap;
    gap: 12px;
    padding: 8px 12px;
    font-size: 11px;
  }
  .workflow-example-bar nav {
    flex-wrap: wrap;
    gap: 12px;
  }
}
</style>
