import { useApp } from "../../../data/state";
import { Sleep } from "../../../features/sleep";
import { Screen } from "../../../ui/shell";

export default function Page() {
  const { circle } = useApp();
  return (
    <Screen title="Sleep">
      <Sleep key={circle?.id} />
    </Screen>
  );
}
