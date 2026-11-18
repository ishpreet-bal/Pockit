import { Redirect } from 'expo-router';

/** Everything that used to be here now lives on Profile. Kept so old links still land somewhere sensible. */
export default function More() {
  return <Redirect href="/me" />;
}
