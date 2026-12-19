export function viewExistingCollectionRuns({ closeForm, refresh, navigate }) {
  closeForm();
  refresh();
  navigate("#/collection-runs");
}
