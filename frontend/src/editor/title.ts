import Document from '@tiptap/extension-document'
import { mergeAttributes, Node } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

/**
 * Every note starts with a title line: always big, plain text, possibly empty (then it's
 * a smaller line, and the card shows no title). Return in it goes on to the text below.
 */
export const Title = Node.create({
  name: 'title',
  content: 'text*',
  marks: '',
  defining: true,
  parseHTML: () => [{ tag: 'h1.note-title' }],
  renderHTML: ({ HTMLAttributes }) => ['h1', mergeAttributes(HTMLAttributes, { class: 'note-title', dir: 'auto' }), 0],
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state, view } = editor
        if (state.selection.$from.parent.type !== this.type) return false
        const tr = state.tr
        if (!state.selection.empty) tr.deleteSelection()
        // At its end, with an empty line right below (a new note): just go down to it.
        const $at = tr.selection.$from, next = tr.doc.maybeChild($at.index(0) + 1)
        if ($at.parentOffset === $at.parent.content.size && next?.type.name === 'paragraph' && next.content.size === 0) {
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, $at.after() + 1)).scrollIntoView())
          return true
        }
        tr.split(tr.selection.from, 1, [{ type: state.schema.nodes.paragraph }])
        view.dispatch(tr.scrollIntoView())
        return true
      },
    }
  },
})

export const TitledDocument = Document.extend({ content: 'title block+' })
