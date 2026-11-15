import { useLocalSearchParams } from "expo-router";
import { Profile } from "../../../../features/account";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen title="Member">
      <Profile id={id} />
    </Screen>
  );
}
