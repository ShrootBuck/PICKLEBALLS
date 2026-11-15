import { Profile } from "../../../features/account";
import { Screen } from "../../../ui/shell";

export default function Page() {
  return (
    <Screen root title="You">
      <Profile />
    </Screen>
  );
}
