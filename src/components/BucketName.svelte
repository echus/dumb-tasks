<script lang="ts">
  import Icon from './Icon.svelte';
  import { bucketIcons } from '$lib/ui/icons';
  import { BUCKET_LABELS, type Bucket } from '$lib/types';

  // A bucket's icon and name, for the desktop headings and the phone tabs. In a column of
  // them (the task menu's "Move to"), `aligned` gives every icon the widest one's room, so
  // the names line up.
  let { bucket, aligned = false }: { bucket: Bucket; aligned?: boolean } = $props();

  const SIZE = 14;
  const icon = $derived(bucketIcons[bucket]);
  const widest = SIZE * Math.max(...Object.values(bucketIcons).map((i) => i.widthRatio ?? 1));
</script>

<span class="name">
  <span class="icon" style:width={aligned ? `${widest}px` : null}
    ><Icon svg={icon.svg} size={SIZE} widthRatio={icon.widthRatio} /></span
  >
  {BUCKET_LABELS[bucket]}
</span>

<style>
  .name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  /* Nudged a touch below the line box's centre: the names are lowercase, but every one
     has a tall letter, so the eye centres between the x-height and the ascenders */
  .icon {
    display: inline-grid;
    color: var(--muted);
    transform: translateY(0.05em);
  }
</style>
