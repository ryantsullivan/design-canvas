import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldLabel,
  Textarea,
} from '@kit';

export default function Example() {
  return (
    <Dialog defaultOpen>
      <DialogTrigger asChild>
        <Button variant="secondary">Ask a question</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask Jonas a question</DialogTitle>
          <DialogDescription>The request waits until Jonas answers.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field>
            <FieldLabel>Your question</FieldLabel>
            <Textarea placeholder="Could a refurbished one work?" />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          <Button>Send question</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
