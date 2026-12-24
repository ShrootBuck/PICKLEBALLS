import { Redirect, useLocalSearchParams } from "expo-router";

// Older library links open the same full-screen editor as a fresh recording.
export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Redirect href={{ pathname: "/timelapse/edit/[id]", params: { id } }} />
  );
}
