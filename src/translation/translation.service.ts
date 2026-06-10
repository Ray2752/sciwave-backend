import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GoogleGenAI } from '@google/genai';
import { ConfigService } from '@nestjs/config';
import { Resource } from '../resources/entities/resource.entity';
import { Language } from '../languages/entities/language.entity';
import { Category } from '../categories/entities/category.entity';
import { ResourcesService } from '../resources/resources.service';

interface TranslatedContent {
  title: string;
  content: string;
}

@Injectable()
export class TranslationService {
  private readonly gemini: GoogleGenAI;
  private readonly model: string;

  constructor(
    @InjectRepository(Resource)
    private readonly resourceRepository: Repository<Resource>,
    @InjectRepository(Language)
    private readonly languageRepository: Repository<Language>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    private readonly resourcesService: ResourcesService,
    private readonly configService: ConfigService,
  ) {
    this.gemini = new GoogleGenAI({
      apiKey: this.configService.get<string>('GEMINI_API_KEY'),
    });
    // Pinned to a current GA model; override via env if Google retires it again.
    this.model = this.configService.get<string>('GEMINI_MODEL') ?? 'gemini-2.5-flash';
  }

  async translateResource(id: string): Promise<{ es: Resource; pt: Resource }> {
    const source = await this.resourceRepository.findOne({
      where: { id },
      relations: ['category', 'language'],
    });

    if (!source) throw new NotFoundException(`Resource ${id} not found`);
    if (source.language.code !== 'en') {
      throw new BadRequestException('Only English resources can be translated');
    }

    const [esLang, ptLang] = await Promise.all([
      this.languageRepository.findOne({ where: { code: 'es' } }),
      this.languageRepository.findOne({ where: { code: 'pt' } }),
    ]);

    if (!esLang || !ptLang) {
      throw new BadRequestException('Spanish or Portuguese language records not found in database');
    }

    const [esCat, ptCat] = await Promise.all([
      this.categoryRepository.findOne({ where: { slug: source.category.slug, language: { code: 'es' } }, relations: ['language'] }),
      this.categoryRepository.findOne({ where: { slug: source.category.slug, language: { code: 'pt' } }, relations: ['language'] }),
    ]);

    if (!esCat || !ptCat) {
      throw new BadRequestException(
        `Category with slug "${source.category.slug}" not found in Spanish or Portuguese. Create matching categories first.`,
      );
    }

    const [esTranslation, ptTranslation] = await Promise.all([
      this.callGemini(source.title, source.content, 'Spanish'),
      this.callGemini(source.title, source.content, 'Portuguese (Brazil)'),
    ]);

    const [esResource, ptResource] = await Promise.all([
      this.resourcesService.create({
        title: esTranslation.title,
        content: esTranslation.content,
        categoryId: esCat.id,
        languageId: esLang.id,
        id_crosslanguage: source.id_crosslanguage,
        source_url: source.source_url,
        image_url: source.image_url,
        status: source.status,
      }),
      this.resourcesService.create({
        title: ptTranslation.title,
        content: ptTranslation.content,
        categoryId: ptCat.id,
        languageId: ptLang.id,
        id_crosslanguage: source.id_crosslanguage,
        source_url: source.source_url,
        image_url: source.image_url,
        status: source.status,
      }),
    ]);

    return { es: esResource, pt: ptResource };
  }

  private async callGemini(title: string, content: string, targetLanguage: string): Promise<TranslatedContent> {
    const prompt = `You are a scientific and educational translator. Translate the following article accurately into ${targetLanguage}.

Guidelines:
- Maintain scientific accuracy and use appropriate academic vocabulary
- Preserve the original structure, paragraph breaks, and formatting
- For Portuguese, use Brazilian Portuguese conventions
- Return ONLY a valid JSON object with no extra text: {"title": "...", "content": "..."}

Title: ${title}

Content:
${content}`;

    let text: string;
    try {
      const response = await this.gemini.models.generateContent({
        model: this.model,
        contents: prompt,
      });
      text = response.text ?? '';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new ServiceUnavailableException(
        `Gemini translation request failed for ${targetLanguage}: ${message}`,
      );
    }

    const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();

    try {
      return JSON.parse(cleaned) as TranslatedContent;
    } catch {
      throw new BadRequestException(`Gemini returned invalid JSON for ${targetLanguage} translation`);
    }
  }
}
