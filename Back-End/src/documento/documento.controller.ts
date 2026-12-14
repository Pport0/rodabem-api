import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DocumentoService } from './documento.service';
import { CreateDocumentoDto } from './dto/create-documento.dto';
import { UpdateDocumentoDto } from './dto/update-documento.dto';
import { ScanDocumentoService } from './scan/scan-documento.service';

@UseGuards(JwtAuthGuard)
@Controller('documentos')
export class DocumentoController {
  constructor(
    private readonly documentoService: DocumentoService,
    private readonly scanDocumentoService: ScanDocumentoService,
  ) {}

  @Post()
  create(@Req() req, @Body() dto: CreateDocumentoDto) {
    return this.documentoService.create(req.user.userId, dto);
  }

  @Post('scan')
  @UseInterceptors(FileInterceptor('documento'))
  scan(@Req() req, @UploadedFile() file: any) {
    return this.scanDocumentoService.processarDocumento(req.user.userId, file);
  }

  @Get()
  findAll(@Req() req) {
    return this.documentoService.findAll(req.user.userId);
  }

  @Get('alertas')
  alertas(@Req() req) {
    return this.documentoService.alertasVencimento(req.user.userId);
  }

  @Get(':id/arquivo')
  async getArquivo(@Req() req, @Param('id', ParseIntPipe) id: number) {
    const url = await this.documentoService.getArquivoUrl(req.user.userId, id);
    return { url };
  }

  @Get(':id')
  findOne(@Req() req, @Param('id', ParseIntPipe) id: number) {
    return this.documentoService.findOne(req.user.userId, id);
  }

  @Put(':id')
  updatePut(
    @Req() req,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDocumentoDto,
  ) {
    return this.documentoService.update(req.user.userId, id, dto);
  }

  @Patch(':id')
  update(
    @Req() req,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDocumentoDto,
  ) {
    return this.documentoService.update(req.user.userId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req, @Param('id', ParseIntPipe) id: number) {
    return this.documentoService.remove(req.user.userId, id);
  }
}