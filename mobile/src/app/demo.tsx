import { useReducer, useState } from "react";
import { Image, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  createDemoCircle,
  demoCircleName,
  otherMember,
  selectedTask,
  taskStatus,
  updateDemoCircle,
} from "../../../lib/reviewer-demo";
import {
  Brand,
  Button,
  Card,
  c,
  Field,
  layout,
  Row,
  replace,
  Section,
  Sheet,
  T,
} from "../ui/kit";

export default function DemoCircle() {
  const [circle, dispatch] = useReducer(
    updateDemoCircle,
    undefined,
    createDemoCircle,
  );
  const [create, setCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(false);
  const task = selectedTask(circle);
  const mine = task.owner === circle.member;
  function clearDraft() {
    setNote("");
    setPhoto(false);
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 18,
          gap: 20,
          maxWidth: 680,
          width: "100%",
          alignSelf: "center",
        }}
      >
        <View style={[layout.row, { justifyContent: "space-between" }]}>
          <Brand />
          <Button
            compact
            kind="plain"
            label="Exit demo"
            onPress={() => replace("/")}
          />
        </View>
        <View style={{ gap: 6 }}>
          <T size={12} weight="600" color={c.pink}>
            Demo circle
          </T>
          <T size={32} weight="600">
            {demoCircleName}
          </T>
          <T color={c.muted}>
            Try a task as Alex, then switch to Riley to review the proof. Your
            changes last until you leave this demo.
          </T>
        </View>
        <Card>
          <View style={[layout.wrap, { justifyContent: "space-between" }]}>
            <T weight="600">Viewing as {circle.member}</T>
            <Button
              compact
              kind="outline"
              label={`Switch to ${otherMember(circle.member)}`}
              onPress={() => {
                clearDraft();
                dispatch({ type: "switch" });
              }}
            />
          </View>
        </Card>
        <Section
          title="Circle tasks"
          action={
            <Button
              compact
              kind="primary"
              label="Create task"
              onPress={() => {
                setTitle("");
                setCreate(true);
              }}
            />
          }
        >
          <Card list>
            {circle.tasks.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                detail={`${item.owner} · ${taskStatus(item)}`}
                right={
                  item.id === task.id ? (
                    <T size={12} color={c.pink}>
                      Selected
                    </T>
                  ) : undefined
                }
                onPress={() => {
                  clearDraft();
                  dispatch({ type: "select", id: item.id });
                }}
              />
            ))}
          </Card>
        </Section>
        <Card
          title={task.title}
          detail={`${task.owner} · ${taskStatus(task)}`}
          prominent
        >
          {(task.proof || photo) && (
            <Image
              accessible
              accessibilityLabel="Sample proof: a study of translucent pink glass spheres"
              source={require("../../assets/rose-glass.jpg")}
              style={{
                width: "100%",
                height: undefined,
                aspectRatio: 2,
                borderRadius: 12,
              }}
              resizeMode="cover"
            />
          )}
          {!!task.proof?.note && <T>{task.proof.note}</T>}
          {task.review && (
            <View style={{ gap: 4 }}>
              <T weight="600">
                {task.review.author} {task.review.decision} this proof
              </T>
              <T color={c.muted}>{task.review.note}</T>
            </View>
          )}
          {mine && (!task.proof || task.review?.decision === "challenged") && (
            <>
              <Button
                kind="outline"
                disabled={photo}
                label={photo ? "Sample photo attached" : "Attach sample photo"}
                onPress={() => setPhoto(true)}
              />
              <Field
                label="Proof note (optional)"
                multiline
                maxLength={500}
                value={note}
                onChangeText={setNote}
              />
              <Button
                kind="primary"
                label="Submit proof"
                disabled={!photo}
                onPress={() => {
                  dispatch({ type: "proof", note });
                  clearDraft();
                }}
              />
            </>
          )}
          {!mine && task.proof && !task.review && (
            <>
              <Field
                label="Your verdict"
                placeholder="Explain your verdict"
                multiline
                maxLength={500}
                value={note}
                onChangeText={setNote}
              />
              <View style={layout.wrap}>
                {(["approved", "challenged"] as const).map((decision) => (
                  <Button
                    key={decision}
                    kind={decision === "approved" ? "primary" : "outline"}
                    disabled={!note.trim()}
                    label={
                      decision === "approved"
                        ? "Approve proof"
                        : "Challenge proof"
                    }
                    onPress={() => {
                      dispatch({ type: "review", decision, note });
                      clearDraft();
                    }}
                  />
                ))}
              </View>
            </>
          )}
          {mine && task.proof && !task.review && (
            <T color={c.muted}>
              Switch to {otherMember(circle.member)} to review this proof.
            </T>
          )}
          {!mine && !task.proof && (
            <T color={c.muted}>Switch to {task.owner} to submit proof.</T>
          )}
        </Card>
      </ScrollView>
      {create && (
        <Sheet title="Create a task" close={() => setCreate(false)}>
          <Field
            label="Task title"
            value={title}
            onChangeText={setTitle}
            maxLength={100}
          />
          <Button
            kind="primary"
            label="Create task"
            disabled={!title.trim()}
            onPress={() => {
              dispatch({ type: "create", title });
              clearDraft();
              setCreate(false);
            }}
          />
        </Sheet>
      )}
    </SafeAreaView>
  );
}
