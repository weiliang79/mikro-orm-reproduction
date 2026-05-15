import 'reflect-metadata';
import { Entity, Filter, ManyToOne, OneToMany, PrimaryKey, Property, ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { Collection, MikroORM } from '@mikro-orm/sqlite';

// Soft-deletable entity — only Post has this relation, Comment does NOT.
// This is the key trigger: autoJoinRefsForFilters recurses into Post (first
// polymorphic target), finds Author has an active filter, adds 'author:ref'
// as a child hint of 'likeable' — then that child is incorrectly applied to
// Comment too, which has no 'author' property → TypeError at populateField.
@Filter({ name: 'softDelete', cond: { deletedAt: null }, default: true })
@Entity()
export class Author {

  @PrimaryKey()
  id!: number;

  @Property()
  name!: string;

  @Property({ nullable: true })
  deletedAt?: Date;

}

@Entity()
export class Post {

  @PrimaryKey()
  id!: number;

  @Property()
  title!: string;

  // ManyToOne to a soft-deletable entity — Comment does NOT have this
  @ManyToOne(() => Author)
  author!: Author;

  @OneToMany(() => Media, media => media.post)
  media = new Collection<Media>(this);

  // Inverse side of polymorphic relation
  @OneToMany(() => UserLike, like => like.likeable)
  likes = new Collection<UserLike>(this);

}

@Entity()
export class Media {

  @PrimaryKey()
  id!: number;

  @Property()
  url!: string;

  @ManyToOne(() => Post, { nullable: true })
  post!: Post | null;
  
}

@Entity()
export class Comment {

  @PrimaryKey()
  id!: number;

  @Property()
  text!: string;

  // Inverse side of polymorphic relation
  @OneToMany(() => UserLike, like => like.likeable)
  likes = new Collection<UserLike>(this);

}

@Entity()
export class User {

  @PrimaryKey()
  id!: number;

  @Property()
  name!: string;

  // Inverse side of polymorphic relation
  @OneToMany(() => UserLike, like => like.user)
  likes = new Collection<UserLike>(this);

}

@Entity()
export class UserLike {

  @PrimaryKey()
  id!: number;

  @ManyToOne(() => User)
  user!: User;

  // Polymorphic relation - can point to either Post or Comment
  // strategy: "select-in" matches the hospital backend (joined also triggers the bug)
  @ManyToOne(() => [Post, Comment], { strategy: "select-in", discriminatorMap: {
    "UserPost": "Post",
    "UserComment": "Comment"
  } })
  likeable!: Post | Comment;

}

let orm: MikroORM;

beforeAll(async () => {
  orm = await MikroORM.init({
    dbName: ":memory:",
    entities: [Post, Comment, UserLike, User, Author, Media],
    metadataProvider: ReflectMetadataProvider,
    debug: ['query', 'query-params'],
    allowGlobalContext: true, // only for testing
  });
  await orm.schema.refresh();
});

afterAll(async () => {
  await orm.close(true);
});

test('basic CRUD example', async () => {
  const author = orm.em.create(Author, { name: 'John Doe' });
  await orm.em.flush();

  const media = orm.em.create(Media, { url: "https://example.com/image.jpg" });

  const post = orm.em.create(Post, { title: "Hello World", author, media: [media] });
  await orm.em.flush();

  const comment = orm.em.create(Comment, { text: "Great post!" });
  await orm.em.flush();

  const user = orm.em.create(User, { name: "Alice" });
  await orm.em.flush();

  const like1 = orm.em.create(UserLike, { user, likeable: post });
  const like2 = orm.em.create(UserLike, { user, likeable: comment });
  await orm.em.flush();
  orm.em.clear();

  const userLoaded = await orm.em.findOneOrFail(User, user.id, { populate: ["likes", "likes.likeable"]});
  
  expect(userLoaded.likes.length).toBe(2);
  expect(userLoaded.likes[0].likeable).toBeInstanceOf(Post);
  expect(userLoaded.likes[1].likeable).toBeInstanceOf(Comment);

  console.log(userLoaded.likes[0].likeable);
  console.log(userLoaded.likes[1].likeable);
});
