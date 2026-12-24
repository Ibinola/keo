'use client';
export function DetailsLink() {
  return (
    <a
      href="#terms"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const terms = document.querySelector<HTMLDetailsElement>('#terms');
        if (terms) {
          terms.open = true;
          terms.querySelector('summary')?.focus({ preventScroll: true });
        }
      }}
    >
      Details
    </a>
  );
}
