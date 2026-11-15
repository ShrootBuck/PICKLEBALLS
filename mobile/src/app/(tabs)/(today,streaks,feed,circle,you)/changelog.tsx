import { Changelog } from "../../../features/more";
import { Screen } from "../../../ui/shell";

export default function Page() {
  return (
    <Screen title="What's new">
      <Changelog />
    </Screen>
  );
}
