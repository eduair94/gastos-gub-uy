<script setup lang="ts">
/** El borrado de la cuenta. El botón se habilita cuando la persona escribe su correo. */
const { t } = useI18n()
const localePath = useLocalePath()
const { user, deleteAccount } = useAuth()

const open = ref(false)
const typed = ref('')
const deleting = ref(false)
const failure = ref('')
const matches = computed(() => typed.value.trim().toLowerCase() === user.value?.email)

watch(open, () => {
  typed.value = ''
  failure.value = ''
})

async function confirm() {
  if (!matches.value || deleting.value) return
  deleting.value = true
  failure.value = ''
  try {
    await deleteAccount(typed.value)
  }
  catch (error) {
    failure.value = (fetchErrorStatus(error) < 500 && serverReason(error)) || t('accountPage.deleteError')
    return
  }
  finally {
    deleting.value = false
  }
  open.value = false
  await navigateTo(localePath('/'))
}
</script>

<template>
  <section class="panel del">
    <h2 class="u-eyebrow">
      {{ t('accountPage.deleteTitle') }}
    </h2>
    <p class="del__text">
      {{ t('accountPage.deleteWhat') }}
    </p>
    <v-btn
      class="del__open"
      variant="text"
      color="error"
      @click="open = true"
    >
      {{ t('accountPage.deleteAction') }}
    </v-btn>

    <SiteDialog
      v-model="open"
      :label="t('accountPage.deleteTitle')"
      :persistent="deleting"
      max-width="480"
    >
      <v-form
        class="del__dialog"
        @submit.prevent="confirm"
      >
        <h2 class="del__title">
          {{ t('accountPage.deleteQuestion') }}
        </h2>
        <p class="del__text">
          {{ t('accountPage.deleteWhat') }}
        </p>
        <v-text-field
          v-model="typed"
          type="email"
          autocomplete="off"
          autofocus
          :label="t('accountPage.deleteType', { email: user?.email })"
          hide-details
        />
        <p
          v-if="failure"
          class="del__error"
          role="alert"
        >
          {{ failure }}
        </p>
        <div class="del__actions">
          <v-btn
            variant="outlined"
            :disabled="deleting"
            @click="open = false"
          >
            {{ t('accountPage.deleteCancel') }}
          </v-btn>
          <v-btn
            type="submit"
            color="error"
            variant="flat"
            :disabled="!matches"
            :loading="deleting"
          >
            {{ t('accountPage.deleteConfirm') }}
          </v-btn>
        </div>
      </v-form>
    </SiteDialog>
  </section>
</template>

<style scoped>
.del { display: grid; gap: var(--s-3); padding: var(--s-5); margin-bottom: var(--s-4); }
.del h2 { margin: 0; }
.del__open { justify-self: start; }
.del__text { margin: 0; color: var(--text-muted); font-size: var(--t-sm); line-height: 1.55; }
.del__dialog { display: grid; gap: var(--s-4); padding: var(--s-5); border-radius: var(--r-md); background: var(--surface); color: var(--text); }
.del__title { font-size: var(--t-lg); line-height: 1.25; }
.del__error { margin: 0; color: var(--alerta); font-size: var(--t-sm); }
.del__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--s-2); }
</style>
