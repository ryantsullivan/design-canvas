import { Avatar, AvatarGroup, Row } from '@kit';
import photo from './hills.svg';

export default function Example() {
  return (
    <Row gap={4}>
      <Avatar name="Amara Diallo" size="sm" />
      <Avatar name="Jonas Berg" />
      <Avatar name="Mei Tanaka" size="lg" />
      <Avatar name="Hill Walking Club" size="xl" src={photo} />
      <AvatarGroup>
        <Avatar name="Sofia Marques" />
        <Avatar name="Tunde Okafor" />
        <Avatar name="Lena" />
      </AvatarGroup>
    </Row>
  );
}
