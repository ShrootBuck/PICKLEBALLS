import { CrewRoster } from "@/components/demo/demo-circle";
export const metadata = { title: "Members · Demo circle" };
export default function DemoCrew() {
  return (
    <>
      <div className="demo-section-heading">
        <h1>Circle members</h1>
        <p>4 friends</p>
      </div>
      <CrewRoster />
    </>
  );
}
