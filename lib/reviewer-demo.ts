// Session-local sample data. No identifiers from this module are used in API requests.
export const reviewPeerPrefix = "app-review-peer-";
export const demoCircleName = "Sunday Studio";
export const demoMembers = ["Alex", "Riley"] as const;
export type DemoMember = (typeof demoMembers)[number];
export const otherMember = (member: DemoMember) =>
  member === "Alex" ? "Riley" : "Alex";

export type DemoTask = {
  id: number;
  title: string;
  owner: DemoMember;
  proof: { note: string } | null;
  review: {
    author: DemoMember;
    decision: "approved" | "challenged";
    note: string;
  } | null;
};

type DemoCircle = {
  member: DemoMember;
  tasks: DemoTask[];
  selected: number;
};

type DemoAction =
  | { type: "switch" }
  | { type: "select"; id: number }
  | { type: "create"; title: string }
  | { type: "proof"; note: string }
  | { type: "review"; decision: "approved" | "challenged"; note: string };

export function createDemoCircle(): DemoCircle {
  return {
    member: "Alex",
    selected: 1,
    tasks: [
      {
        id: 1,
        title: "Finish the pink glass study",
        owner: "Riley",
        proof: { note: "I finished the lighting pass on the glass render." },
        review: null,
      },
      {
        id: 2,
        title: "Share a color study",
        owner: "Alex",
        proof: null,
        review: null,
      },
    ],
  };
}

export function taskStatus(task: DemoTask) {
  if (task.review?.decision === "approved") return "Verified";
  if (task.review?.decision === "challenged") return "Challenged";
  return task.proof ? "Awaiting review" : "Open";
}

export function selectedTask(circle: DemoCircle) {
  return (
    circle.tasks.find((task) => task.id === circle.selected) ?? circle.tasks[0]
  );
}

export function updateDemoCircle(
  circle: DemoCircle,
  action: DemoAction,
): DemoCircle {
  switch (action.type) {
    case "switch":
      return { ...circle, member: otherMember(circle.member) };
    case "select":
      return circle.tasks.some((task) => task.id === action.id)
        ? { ...circle, selected: action.id }
        : circle;
    case "create": {
      const title = action.title.trim();
      if (!title || title.length > 100) return circle;
      const id = circle.tasks.length + 1;
      return {
        ...circle,
        selected: id,
        tasks: [
          { id, title, owner: circle.member, proof: null, review: null },
          ...circle.tasks,
        ],
      };
    }
    case "proof":
    case "review": {
      const task = selectedTask(circle);
      let next: DemoTask;
      if (action.type === "proof") {
        if (
          task.owner !== circle.member ||
          task.review?.decision === "approved" ||
          action.note.length > 500
        )
          return circle;
        next = { ...task, proof: { note: action.note.trim() }, review: null };
      } else {
        const note = action.note.trim();
        if (
          task.owner === circle.member ||
          !task.proof ||
          task.review ||
          !note ||
          note.length > 500
        )
          return circle;
        next = {
          ...task,
          review: { author: circle.member, decision: action.decision, note },
        };
      }
      return {
        ...circle,
        tasks: circle.tasks.map((item) => (item.id === next.id ? next : item)),
      };
    }
  }
}
