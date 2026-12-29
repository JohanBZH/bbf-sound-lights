/**
 * The options, as announced: "A / B / C". A long list breaks between two options; an option
 * is only broken itself when it is longer than a whole line (see the stylesheet).
 */
export default function Choices({ labels }: { labels: string[] }): React.JSX.Element {
  return (
    <p className="vote-display__choices" data-testid="vote-display-choices">
      {labels.map((label, index) => (
        <span key={index} className="vote-display__choice">
          {label}
          {/* The slash stays with the option before it: a line may end with one, never
              start with one. */}
          {index < labels.length - 1 && (
            <span className="vote-display__choice-separator" aria-hidden="true">
              /
            </span>
          )}
        </span>
      ))}
    </p>
  )
}
