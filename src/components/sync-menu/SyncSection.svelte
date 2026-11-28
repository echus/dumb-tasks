<script lang="ts">
  import Icon from '../Icon.svelte';
  import DriveTab from './DriveTab.svelte';
  import ManualTab from './ManualTab.svelte';
  import WebDavTab from './WebDavTab.svelte';
  import { sync } from '$lib/sync/sync.svelte';
  import * as ui from '$lib/ui/icons';

  // One section for the ways to keep tasks safe: a pill for each, as only one sync service
  // can be on at a time. It opens on the connected service, else on Drive where there is
  // Drive (most people will want it)

  type Option = 'drive' | 'webdav' | 'manual';

  // Short names, with icons, so all three fit the switch on a narrow phone
  const OPTIONS: { id: Option; label: string; title: string; icon: string }[] = [
    ...(sync.driveAvailable
      ? [{ id: 'drive' as const, label: 'GDrive', title: 'Google Drive', icon: ui.googleDrive }]
      : []),
    { id: 'webdav', label: 'WebDAV', title: 'WebDAV', icon: ui.server },
    { id: 'manual', label: 'Manual', title: 'Save and restore a backup file', icon: ui.file },
  ];

  let picked = $state<Option | null>(null);
  const shown = $derived<Option>(picked ?? sync.service ?? OPTIONS[0].id);

  // The service last tried, so a failed connect shows its error in that service's option
  let tried = $state<'drive' | 'webdav' | null>(null);
  const errorIn = $derived(sync.error ? (sync.service ?? tried) : null);
</script>

<section>
  <h2><span class="icon"><Icon svg={ui.sync} size={14} /></span>Sync</h2>
  <div class="switch services" role="tablist" aria-label="Sync with">
    {#each OPTIONS as option (option.id)}
      <button
        role="tab"
        aria-selected={shown === option.id}
        aria-controls="sync-option"
        title={option.title}
        onclick={() => (picked = option.id)}><Icon svg={option.icon} size={13} />{option.label}</button
      >
    {/each}
  </div>
  <div id="sync-option" role="tabpanel">
    {#if shown === 'drive'}
      <DriveTab showError={errorIn === 'drive'} ontry={() => (tried = 'drive')} />
    {:else if shown === 'webdav'}
      <WebDavTab showError={errorIn === 'webdav'} ontry={() => (tried = 'webdav')} />
    {:else}
      <ManualTab />
    {/if}
  </div>
</section>

<style>
  /* The switch (app.css), with room below before the chosen service's part */
  .services {
    margin-bottom: 12px;
  }
</style>
