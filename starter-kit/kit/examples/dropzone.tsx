import { Dropzone } from '@kit';

export default function Example() {
  return <Dropzone hint="PDF or PNG, up to 10 MB" accept=".pdf,.png" multiple />;
}
