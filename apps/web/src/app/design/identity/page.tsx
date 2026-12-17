import { notFound } from 'next/navigation';
import { homeData } from '../../../lib/home';
import Review from './Review';

export const metadata = { title: 'Keo identity review', robots: { index: false, follow: false } };
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <Review data={homeData()} />;
}
