import CrosswordClueAnnouncer from '@components/h5p-crossword-clue-announcer.js';
import CrosswordInput from '@components/h5p-crossword-input.js';
import CrosswordTable from '@components/h5p-crossword-table.js';
import CrosswordSolutionWord from '@components/h5p-crossword-solution-word.js';
import { sanitizePreviousState } from '@services/sanitize.js';
import Util from '@services/util.js';
import CrosswordGenerator from '@services/h5p-crossword-generator.js';
import './h5p-crossword-content.scss';

/** @constant {number} MIN_WORDS_FOR_CROSSWORD Minimum number of words for crossword. */
const MIN_WORDS_FOR_CROSSWORD = 2;

/** @constant {number} MAXIMUM_TRIES Maximum number of tries to generate crossword grid */
const MAXIMUM_TRIES = 20;

/**
 * Sanitize orientation from previous state.
 * @param {string} orientation Orientation.
 * @returns {string|undefined} Orientation or undefined if invalid.
 */
const sanitizeOrientation = (orientation) => ['across', 'down'].includes(orientation) ? orientation : undefined;

/** @constant {object} FOCUS_SCHEMA Schema for sanitizing the focus. */
const FOCUS_SCHEMA = {
  position: { row: 'number', column: 'number' },
  orientation: sanitizeOrientation,
};

/** @constant {object} PREVIOUS_STATE_SCHEMA Schema for sanitizing the previous state. */
const PREVIOUS_STATE_SCHEMA = {
  crosswordLayout: {
    cols: 'number',
    rows: 'number',
    result: [{
      index: 'number',
      clueId: 'number',
      orientation: sanitizeOrientation,
      startx: 'number',
      starty: 'number',
    }],
  },
  cells: ['string'],
  focus: (focus) => {
    const sanitizedFocus = sanitizePreviousState(focus, FOCUS_SCHEMA);
    const { row, column } = sanitizedFocus?.position ?? {};
    return (row === undefined || column === undefined) ? undefined : sanitizedFocus;
  },
  solutionCells: [{ row: 'number', column: 'number', solutionWordId: 'number' }],
};

/** Class representing the content */
export default class CrosswordContent {
  /**
   * @class
   * @param {object} [params] Parameters.
   * @param {object} [callbacks] Callbacks.
   */
  constructor(params = {}, callbacks) {
    this.params = params;

    this.contentId = params.contentId;

    this.content = document.createElement('div');
    this.content.classList.add('h5p-crossword-content');

    this.callbacks = callbacks || {};
    this.callbacks.onInitialized = callbacks.onInitialized || (() => {});
    this.callbacks.onRead = callbacks.onRead || (() => {});
    this.callbacks.onTableFilled = callbacks.onTableFilled || (() => {});

    this.answerGiven = false;

    this.setCurrentState(this.params.previousState);
  }

  /**
   * Set current state.
   * @param {object} state State to set, must match return value from getCurrentState.
   */
  setCurrentState(state = {}) {
    state = sanitizePreviousState(state, PREVIOUS_STATE_SCHEMA) ?? {};

    this.content.innerHTML = ''; // Clean state

    // Only support uppercase
    this.params.words = (this.params.words || [])
      .filter((word) => {
        return (
          typeof word.answer !== 'undefined' &&
          typeof word.clue !== 'undefined'
        );
      })
      .map((word) => {
        word.answer = Util.htmlToText(Util.toUpperCase(word.answer, Util.UPPERCASE_EXCEPTIONS));
        word.clue = Util.htmlToText(word.clue);
        return word;
      });

    // Restore previous cells or create crossword
    if (state?.crosswordLayout) {
      this.crosswordLayout = state.crosswordLayout;
    }
    else {
      const errorMessages = [];
      let crosswordGenerator;
      let grid;

      if (this.params.words.length < MIN_WORDS_FOR_CROSSWORD) {
        errorMessages.push(params.l10n.couldNotGenerateCrosswordTooFewWords);
      }
      else {
        crosswordGenerator = new CrosswordGenerator({
          words: this.params.words,
          config: {
            poolSize: this.params.poolSize,
          },
        });
        grid = crosswordGenerator.getSquareGrid(MAXIMUM_TRIES);

        if (!grid) {
          errorMessages.push(this.params.l10n.couldNotGenerateCrossword);
        }
      }

      let badWords = crosswordGenerator?.getBadWords();
      if (badWords?.length) {
        badWords = badWords.map((badWord) => `${badWord.answer}`).join(', ');

        errorMessages.push(this.params.l10n.problematicWords.replace(/@words/g, badWords));
      }

      if (errorMessages.length) {
        console.warn(`H5P.Crossword: ${errorMessages.join(' ')}`);
      }

      if (!grid) {
        const message = document.createElement('div');
        message.classList.add('h5p-crossword-message');
        message.innerText = errorMessages.join(' ');
        this.content.appendChild(message);

        this.couldNotGenerateCrossword = true;
        this.callbacks.onInitialized(false);
        return;
      }

      this.crosswordLayout = crosswordGenerator.export(grid);
    }

    const tableWrapper = document.createElement('div');
    tableWrapper.classList.add('h5p-crossword-table-wrapper');

    // Clue announcer
    this.clueAnnouncer = new CrosswordClueAnnouncer();
    tableWrapper.appendChild(this.clueAnnouncer.getDOM());

    this.crosswordLayout.result = this.crosswordLayout.result.map((word) => {
      word.clue = this.params.words[word.index].clue;
      word.answer = this.params.words[word.index].answer;
      word.extraClue = this.params.words[word.index].extraClue;

      return word;
    });

    // Table
    this.table = new CrosswordTable(
      {
        scoreWords: this.params.scoreWords,
        applyPenalties: this.params.applyPenalties,
        theme: this.params.theme,
        contentId: this.contentId,
        dimensions: {
          rows: this.crosswordLayout.rows,
          columns: this.crosswordLayout.cols,
        },
        instantFeedback: this.params.instantFeedback,
        solutionWord: this.params.solutionWord,
        words: this.crosswordLayout.result,
        addExtraMarkerForEmptyCells: this.params.addExtraMarkerForEmptyCells,
        a11y: this.params.a11y,
        l10n: {
          across: this.params.l10n.across,
          down: this.params.l10n.down,
        },
      },
      {
        onInput: ((params, quiet) => {
          this.handleTableInput(params, quiet);
        }),
        onFocus: ((params) => {
          this.handleTableFocus(params);
        }),
        onRead: ((text) => {
          this.callbacks.onRead(text);
        }),
      },
    );
    tableWrapper.appendChild(this.table.getDOM());
    this.content.appendChild(tableWrapper);

    const cellsWithMarkers = this.table.addSolutionWord(this.params.solutionWord, state.solutionCells);
    if (this.params.solutionWord !== '') {
      if (cellsWithMarkers.length > 0) {
        this.solutionWord = new CrosswordSolutionWord({
          cellsWithMarkers: cellsWithMarkers,
          tableWidth: this.crosswordLayout.cols,
        });
        tableWrapper.appendChild(this.solutionWord.getDOM());
      }
      else {
        console.warn(
          'H5P.Crossword: There are not enough matching characters for the overall solution word in the crossword.',
        );
      }
    }

    // Input Area
    this.inputarea = new CrosswordInput(
      {
        words: this.crosswordLayout.result.filter((word) => word.orientation !== 'none'),
        contentId: this.contentId,
        overlayContainer: this.content,
        applyPenalties: this.params.applyPenalties,
        l10n: {
          across: this.params.l10n.across,
          down: this.params.l10n.down,
          extraClue: this.params.l10n.extraClue,
          closeWindow: this.params.l10n.closeWindow,
        },
        a11y: this.params.a11y,
      },
      {
        onFieldInput: ((params) => {
          this.handleFieldInput(params);
        }),
        onRead: ((text) => {
          this.callbacks.onRead(text);
        }),
      },
    );
    this.content.appendChild(this.inputarea.getDOM());

    // Restore previous cells
    if (state.cells) {
      this.table.setAnswers(state.cells);
      this.answerGiven = true;
    }

    // Restore previous focus
    if (typeof state.focus?.position?.row === 'number') {
      this.table.setcurrentOrientation(
        state.focus.orientation,
        state.focus.position,
      );

      this.table.focusCell(state.focus.position);
    }

    this.resize();
    this.callbacks.onInitialized(true);
  }

  /**
   * Return the DOM for this class.
   * @returns {HTMLElement} DOM for this class.
   */
  getDOM() {
    return this.content;
  }

  resize() {
    if (!this.table) {
      return;
    }
    const tableRect = this.table.resize();
    this.inputarea.resize({ height: tableRect.height });

    if (this.solutionWord) {
      this.solutionWord.resize();
    }
  }

  /**
   * Get correct responses pattern for xAPI.
   * @returns {string[]} Correct response for each cell.
   */
  getXAPICorrectResponsesPattern() {
    return this.table.getXAPICorrectResponsesPattern();
  }

  /**
   * Get current response for xAPI.
   * @returns {string} Responses for each cell joined by [,].
   */
  getXAPIResponse() {
    return this.table.getXAPIResponse();
  }

  /**
   * Get xAPI description suitable for H5P's reporting module.
   * @returns {string} HTML with placeholders for fields to be filled in.
   */
  getXAPIDescription() {
    return this.table.getXAPIDescription();
  }

  /**
   * Reset.
   * @param {object} [params] Parameters.
   * @param {boolean} [params.keepCorrectAnswers] If true, correct answers are kept.
   */
  reset(params = {}) {
    if (this.params.words.length < MIN_WORDS_FOR_CROSSWORD) {
      return;
    }

    this.inputarea.reset();

    const answerWasKept = this.table.reset(
      { keepCorrectAnswers: params.keepCorrectAnswers },
    );

    if (this.solutionWord) {
      this.solutionWord.reset(
        { keepCorrectAnswers: params.keepCorrectAnswers },
      );
    }

    this.answerGiven = answerWasKept;
  }

  /**
   * Check if result has been submitted or input has been given.
   * @returns {boolean} True, if answer was given.
   * @see contract at {@link https://h5p.org/documentation/developers/contracts#guides-header-1}
   */
  getAnswerGiven() {
    return this.answerGiven;
  }

  /**
   * Get score.
   * @returns {number} Score.
   */
  getScore() {
    if (this.params.words.length < MIN_WORDS_FOR_CROSSWORD || !this.table) {
      return 0;
    }

    return this.table.getScore();
  }

  /**
   * Get maximum score
   * @returns {number} Maximum score.
   */
  getMaxScore() {
    if (this.params.words.length < MIN_WORDS_FOR_CROSSWORD || !this.table) {
      return 0;
    }

    return this.table.getMaxScore();
  }

  /**
   * Answer call to return the current state.
   * @returns {object|undefined} Current state.
   */
  getCurrentState() {
    if (this.params.words.length < MIN_WORDS_FOR_CROSSWORD || !this.table) {
      return;
    }

    const cells = this.table.getAnswers();
    const focus = this.table.getFocus();
    /*
     * H5P integrations may (for instance) show a restart button if there is
     * a previous state set, so here not storing the state if no answer has been
     * given by the user and there's no order stored previously - preventing
     * to show up that restart button without the need to.
     */
    if (
      !cells.some((item) => item !== undefined) &&
      typeof focus.position.row === 'undefined'
    ) {
      return;
    }

    // Position of the solution word cells in the crossword
    const solutionCells = this.table?.getSolutionWordCellPositions();

    const crosswordLayout = {
      cols: this.crosswordLayout.cols,
      rows: this.crosswordLayout.rows,
      result: this.crosswordLayout.result.map((word) => {
        return {
          index: word.index,
          clueId: word.clueId,
          orientation: word.orientation,
          startx: word.startx,
          starty: word.starty,
        };
      }),
    };

    return { crosswordLayout, cells, focus, solutionCells };
  }

  /**
   * Check answer.
   */
  checkAnswer() {
    this.disable();

    if (this.params.scoreWords) {
      const results = this.table.checkAnswerWords();
      this.inputarea.checkAnswerWords(results);
    }
    else {
      const results = this.table.checkAnswer();
      this.inputarea.checkAnswer(results);
    }
  }

  /**
   * Check whether all relevant cells have been filled.
   * @returns {boolean} True, if all relevant cells have been filled, else false.
   */
  isTableFilled() {
    return this.table && this.table.isFilled();
  }

  /**
   * Show solution.
   */
  showSolutions() {
    if (this.params.words.length < MIN_WORDS_FOR_CROSSWORD) {
      return;
    }

    this.disable();

    this.table.showSolutions();

    if (this.solutionWord) {
      this.solutionWord.showSolutions();
    }

    this.inputarea.showSolutions(this.crosswordLayout.result);
  }

  /**
   * Handle input from input fields.
   * @param {object} params parameters.
   */
  handleFieldInput(params) {
    this.table.fillGrid(params);
    this.answerGiven = true;
  }

  /**
   * Handle input from table.
   * @param {object} params parameters.
   * @param {boolean} [quiet] If true, only sync.
   */
  handleTableInput(params, quiet = false) {
    if (this.solutionWord && params.solutionWordId) {
      this.solutionWord.setCell(params.solutionWordId - 1, params.answer);
    }

    if (params.inputFieldUpdates) {
      this.inputarea.fillFields(params.inputFieldUpdates);
    }

    this.answerGiven = true;

    if (params.checkFilled && this.isTableFilled() && !quiet) {
      this.callbacks.onTableFilled();
    }
  }

  /**
   * Handle table getting focus.
   * @param {object} params parameters.
   */
  handleTableFocus(params) {
    const wordData = this.crosswordLayout.result
      .filter((word) => word.orientation !== 'none')
      .filter((word) => word.orientation === params.orientation && word.clueId === params.clueId);

    if (wordData.length > 0) {
      this.clueAnnouncer.setClue({
        clue: wordData[0].clue,
        orientation: this.params.l10n[wordData[0].orientation],
        clueId: wordData[0].clueId,
        answerLength: wordData[0].answer.length,
      });
    }

    this.inputarea.focusClue(params);
  }

  /**
   * Enable content.
   */
  enable() {
    this.table.enable();
    this.inputarea.enable();
  }

  /**
   * Disable content.
   */
  disable() {
    this.table.disable();
    this.table.unhighlight();
    this.inputarea.disable();
    this.inputarea.unhighlight();
    this.clueAnnouncer.reset();
  }

  /**
   * Add CSS style.
   * @param {string} css CSS style.
   */
  addStyle(css) {
    const style = document.createElement('style');
    style.appendChild(document.createTextNode(css));
    document.querySelector('head').appendChild(style);
  }
}
