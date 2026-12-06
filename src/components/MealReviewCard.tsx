import type { LatestReviews } from '../lib/reviews'
import { WeeklyReviewPanel } from './TrainingReviewCard'

export function MealReviewCard({ reviews }: { reviews: LatestReviews | null }) {
  return <WeeklyReviewPanel kind="meals" reviews={reviews} />
}
