import { TimelapseLibrary } from "../../../../features/timelapse";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  return (
    <Screen title="Timelapses">
      <TimelapseLibrary />
    </Screen>
  );
}
