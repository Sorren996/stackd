import { MR } from "./mealReviewTheme";

export default function MealReviewHero({ headline }) {
  return (
    <div className="stackd-on-field px-1">
      <h2
        className="mt-2"
        style={{
          fontSize: 25,
          fontWeight: 500,
          lineHeight: 1.24,
          letterSpacing: "-0.01em",
          color: MR.onGround,
        }}
      >
        {headline}
      </h2>
    </div>
  );
}