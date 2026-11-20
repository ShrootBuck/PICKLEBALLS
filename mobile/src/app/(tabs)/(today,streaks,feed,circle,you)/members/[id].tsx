import { useLocalSearchParams } from "expo-router";
import { Profile } from "../../../../features/account";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Profile id={id} />;
}
