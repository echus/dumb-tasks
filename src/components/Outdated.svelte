<!-- Shown instead of the app when a newer version of it has upgraded this device's tasks -->
<main>
  <p>There is a new version of Dumb Tasks. Reload the app to continue.</p>
  <button class="action" onclick={() => location.reload()}>Reload</button>
</main>

<style>
  main {
    flex: 1;
    padding: 24px 0;
  }

  p {
    margin: 0 0 12px;
  }
</style>
