import { useLocalSearchParams } from "expo-router";
import { Profile } from "../../../../features/profile";

export { ProfileError as ErrorBoundary } from "../../../../features/profile";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Profile key={id} id={id} />;
}
